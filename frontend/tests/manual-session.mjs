// 关闭最后一个页面时也要释放临时浏览器和服务。
export function waitForReview(browser, input = process.stdin) {
  return new Promise((resolve) => {
    const check = () => {
      if (!browser.contexts().some((c) => c.pages().some((p) => !p.isClosed())))
        finish();
    };
    const timer = setInterval(check, 400);
    function finish() {
      clearInterval(timer);
      browser.off("disconnected", finish);
      input.off("data", finish);
      input.pause();
      resolve();
    }
    input.once("data", finish);
    browser.once("disconnected", finish);
    check();
  });
}
