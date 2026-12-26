(function () {
  var params = new URLSearchParams(window.location.search);
  var success = params.get('success') === 'true';
  var rawError = params.get('error');
  var error = success
    ? null
    : (rawError && rawError.trim()
        ? rawError.trim().slice(0, 300)
        : 'Google Calendar authorization was not completed. Please try connecting again.');

  try {
    localStorage.setItem(
      'vow:google-calendar-oauth-result',
      JSON.stringify({
        success: success,
        error: error,
        receivedAt: Date.now(),
      })
    );
    localStorage.setItem('vow:open-connect-after-oauth', 'true');
  } catch (err) {
    console.warn('[VOW Calendar OAuth] Could not persist callback result:', err);
  }

  window.location.replace('/');
})();
