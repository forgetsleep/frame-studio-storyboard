package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
final class ConnectionVault {
  record Connection(String id, String name, String protocol, String baseUrl, List<String> models, String key) {
    Connection { models = models == null ? List.of() : List.copyOf(models); }
    String model() { return models.isEmpty() ? "" : models.get(0); }
    Connection withModel(String selected) { return new Connection(id, name, protocol, baseUrl, List.of(selected), key); }
    @Override public String toString() { return "Connection[redacted]"; }
  }
  private final Path directory;
  private final Path keyFile;
  private final String master;
  private final ObjectMapper json;
  private final SecureRandom random = new SecureRandom();

  ConnectionVault(ObjectMapper json, @Value("${app.chat.directory}") String directory,
      @Value("${app.chat.master-key:}") String master, @Value("${app.chat.key-file}") String keyFile) {
    this.json = json;
    this.directory = Path.of(directory);
    this.master = master;
    this.keyFile = Path.of(keyFile);
  }

  private byte[] masterKey(boolean firstWrite) throws IOException {
    if (!master.isBlank()) return Base64.getDecoder().decode(master.strip());
    if (firstWrite && !Files.exists(keyFile)) {
      try (var entries = Files.newDirectoryStream(directory, "*.vault")) {
        if (entries.iterator().hasNext()) throw new IOException();
      }
      Files.createDirectories(keyFile.toAbsolutePath().getParent());
      byte[] key = new byte[32];
      random.nextBytes(key);
      if (keyFile.getFileSystem().supportedFileAttributeViews().contains("posix")) {
        Files.createFile(keyFile, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.write(keyFile, key, StandardOpenOption.WRITE);
      } else {
        Files.write(keyFile, key, StandardOpenOption.CREATE_NEW);
      }
    }
    if (!Files.isRegularFile(keyFile, LinkOption.NOFOLLOW_LINKS)) throw new IOException();
    return Files.readAllBytes(keyFile);
  }

  private Path file(String actor) {
    return directory.resolve(UUID.fromString(actor) + ".vault");
  }

  private Cipher cipher(String actor, int mode, byte[] nonce) throws GeneralSecurityException, IOException {
    byte[] key = masterKey(mode == Cipher.ENCRYPT_MODE);
    if (key.length != 32) throw new IOException();
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
    cipher.updateAAD(actor.getBytes(StandardCharsets.UTF_8));
    return cipher;
  }

  private ResponseStatusException unavailable() {
    return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "无法读写个人连接，请检查后端密钥与存储权限，勿覆盖旧密钥");
  }

  synchronized List<Connection> read(String actor) {
    Path path = file(actor);
    if (Files.notExists(path)) return new ArrayList<>();
    try {
      byte[] data = Files.readAllBytes(path);
      byte[] nonce = Arrays.copyOf(data, 12);
      byte[] plain = cipher(actor, Cipher.DECRYPT_MODE, nonce).doFinal(data, 12, data.length-12);
      JsonNode root = json.readTree(plain);
      if (!root.isArray()) throw new IOException();
      var items = new ArrayList<Connection>();
      for (JsonNode node : root) {
        var models = new ArrayList<String>();
        if (node.path("models").isArray())
          for (JsonNode item : node.path("models")) if (item.isTextual() && !item.asText().isBlank()) models.add(item.asText());
        if (models.isEmpty() && node.path("model").isTextual() && !node.path("model").asText().isBlank())
          models.add(node.path("model").asText());
        items.add(new Connection(node.path("id").asText(), node.path("name").asText(),
            node.path("protocol").asText(), node.path("baseUrl").asText(), models, node.path("key").asText()));
      }
      return items;
    } catch (Exception e) { throw unavailable(); }
  }

  synchronized void change(String actor, String remove, Connection add) {
    var items = read(actor);
    if (remove != null && !items.removeIf(c -> c.id().equals(remove)))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "个人连接不存在");
    if (add != null) items.add(add);
    if (items.size() > 20) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "每人最多保存 20 个连接");
    try {
      Files.createDirectories(directory);
      if (items.isEmpty()) { Files.delete(file(actor)); return; }
      byte[] nonce = new byte[12];
      random.nextBytes(nonce);
      byte[] bytes = cipher(actor, Cipher.ENCRYPT_MODE, nonce).doFinal(json.writeValueAsBytes(items));
      Path tmp = Files.createTempFile(directory, "chat-", ".tmp");
      try {
        Files.write(tmp, ByteBuffer.allocate(bytes.length+12).put(nonce).put(bytes).array());
        Files.move(tmp, file(actor), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
      } finally { Files.deleteIfExists(tmp); }
    } catch (Exception e) { throw unavailable(); }
  }
}
