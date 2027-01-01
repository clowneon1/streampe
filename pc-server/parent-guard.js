const PARENT_CHECK_MS = 3000;

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * Calls onGone once when the program that started this server is gone: its
 * end of our output closed, or its process (parentPid) stopped. Without this,
 * a failed log write is itself logged, which fails again without end.
 */
function watchParent({ parentPid, onGone, streams = [process.stdout, process.stderr], checkMs = PARENT_CHECK_MS }) {
  let timer = null;
  let gone = false;
  const report = (reason) => {
    if (gone) return;
    gone = true;
    clearInterval(timer);
    onGone(reason);
  };
  // The listeners stay attached, so later write errors never become uncaught.
  for (const stream of streams) stream.on('error', () => report('its output was closed'));

  const pid = Number(parentPid);
  if (Number.isInteger(pid) && pid > 0) {
    timer = setInterval(() => { if (!isRunning(pid)) report('StreamPe is no longer running'); }, checkMs);
    timer.unref();
  }
}

module.exports = { watchParent };
