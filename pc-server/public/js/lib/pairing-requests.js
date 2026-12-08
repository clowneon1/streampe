/**
 * Phone pairing view rules (isomorphic - works in Node.js and the browser).
 * Decides when the request dialog opens and when the update notice shows.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.PairingRequests = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const UPDATE_NOTICE_MS = 10 * 60 * 1000;

  // Identifies one set of waiting phones, so a dialog the user closed stays closed
  // until a different phone asks to connect.
  function requestKey(pending) {
    return (Array.isArray(pending) ? pending : []).map(p => p.id).sort().join('|');
  }

  // The dialog opens when phones are waiting and the user has not dismissed this set.
  function shouldShowRequests(pending, dismissedKey) {
    const key = requestKey(pending);
    return key !== '' && key !== dismissedKey;
  }

  function outdatedNoticeVisible(data, now) {
    const seenAt = data && data.outdatedPhoneSeenAt;
    return Boolean(seenAt) && now - seenAt < UPDATE_NOTICE_MS;
  }

  return { requestKey, shouldShowRequests, outdatedNoticeVisible, UPDATE_NOTICE_MS };
});
