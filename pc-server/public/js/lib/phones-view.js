/**
 * Phones tab view rules (isomorphic - works in Node.js and the browser).
 * Decides when the update notice shows and what Remove and Set password warn about.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.PhonesView = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const UPDATE_NOTICE_MS = 10 * 60 * 1000;

  function outdatedNoticeVisible(data, now) {
    const seenAt = data && data.outdatedPhoneSeenAt;
    return Boolean(seenAt) && now - seenAt < UPDATE_NOTICE_MS;
  }

  // Says what Remove really does, which depends on whether a password is set.
  function removeMessage(phone, passwordEnabled) {
    if (passwordEnabled) return `${phone.name} will be disconnected and must enter the password to connect again.`;
    if (phone.outdated) return `${phone.name} uses an older StreamPe app and will reconnect by itself. Set a password to keep phones out.`;
    return `${phone.name} will be disconnected, but can connect again because no password is set. Set a password to keep phones out.`;
  }

  // Shown before a new password signs out phones that are in use. Empty when none are.
  function passwordWarning(phones) {
    const list = Array.isArray(phones) ? phones : [];
    if (!list.length) return '';
    const who = list.length === 1 ? '1 connected phone' : `${list.length} connected phones`;
    const old = list.some(p => p.outdated) ? ' Phones on an older StreamPe app must be updated first.' : '';
    return `${who} must enter the new password before sending more payments.${old} Click again to continue.`;
  }

  return { outdatedNoticeVisible, removeMessage, passwordWarning, UPDATE_NOTICE_MS };
});
