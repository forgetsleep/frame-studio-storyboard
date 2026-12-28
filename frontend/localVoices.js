import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";

const execute = promisify(execFile);
const qwenRoot = process.env.FRAME_QWEN_TTS_DIR || join(homedir(), "Code-Studio/qwen-tts-trial");
const model = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit";
const voices = new Map([
  ["Qwen · Vivian", "Vivian"],
  ["Qwen · Serena", "Serena"],
  ["Qwen · Ryan", "Ryan"],
]);
const systemVoices = new Map([
  ["Tingting", "Tingting"],
  ["Flo", "Flo (中文（中国大陆）)"],
  ["Eddy", "Eddy (中文（中国大陆）)"],
]);
let generating = false;

export default {
  name: "local-voices",
  configureServer(server) {
    server.middlewares.use("/local-voice", async (req, res) => {
      const port = server.config.server.port;
      const origins = ["http://127.0.0.1:" + port, "http://localhost:" + port];
      if (req.method !== "POST" || !origins.includes(req.headers.origin) ||
          req.headers["content-type"] !== "application/json") {
        res.writeHead(403).end();
        return;
      }
      let directory;
      let acquired = false;
      res.setHeader("Cache-Control", "no-store");
      try {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) throw Error("请求过长");
        }
        const { voice, text } = JSON.parse(body);
        if ((!voices.has(voice) && !systemVoices.has(voice)) ||
            typeof text !== "string" || !text.trim() || text.length > 300 ||
            /\[\[|\]\]|^\s*-/.test(text)) {
          res.writeHead(400, {"Content-Type":"application/json"}).end(JSON.stringify({message:"请选择音色并输入 1 至 300 字的旁白。"}));
          return;
        }
        if (generating) {
          res.writeHead(429, {"Content-Type":"application/json"}).end(JSON.stringify({message:"本机正在生成另一段旁白，请稍后重试。"}));
          return;
        }
        generating = acquired = true;
        directory = await mkdtemp(join(tmpdir(), "frame-voice-"));
        let path = join(directory, "speech.wav");
        if (voices.has(voice)) {
          await execute(join(qwenRoot, ".venv/bin/python"), [
            "-m", "mlx_audio.tts.generate", "--model", model,
            "--text", text, "--voice", voices.get(voice), "--lang_code", "Chinese",
            "--file_prefix", "speech", "--output_path", directory, "--max_tokens", "2000",
          ], {
            timeout: 120000, maxBuffer: 2 * 1024 * 1024,
            env: {...process.env, HF_HOME:join(qwenRoot,"models"), HF_HUB_OFFLINE:"1"},
          });
          const files = (await readdir(directory)).filter(name=>/^speech.*\.wav$/.test(name));
          if (files.length !== 1) throw Error("生成结果无效");
          path = join(directory, files[0]);
        } else {
          await execute("/usr/bin/say", ["-v", systemVoices.get(voice), "-o", path,
            "--data-format=LEI16@24000", text], {timeout:20000});
        }
        const wav = await readFile(path);
        if (wav.subarray(0,4).toString() !== "RIFF" || wav.length < 100)
          throw Error("音频文件无效");
        res.writeHead(200, {"Content-Type":"audio/wav"});
        res.end(wav);
      } catch {
        if (!res.headersSent) res.writeHead(503, {"Content-Type":"application/json"}).end(JSON.stringify({
          message:"本机语音生成失败或超时，请检查 Qwen3-TTS 环境后重试，也可选择系统音色。",
        }));
      } finally {
        if (acquired) generating = false;
        if (directory) await rm(directory, {recursive:true,force:true});
      }
    });
  },
};
