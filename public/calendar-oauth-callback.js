(function () {
  try {
    var params = new URLSearchParams(window.location.search);
    localStorage.setItem(
      'vow:google-calendar-oauth-result',
      JSON.stringify({
        success: params.get('success') === 'true',
        error: params.get('error') || null,
        receivedAt: Date.now(),
      })
    );
  } catch (err) {
    console.warn('[VOW Calendar OAuth] Could not persist callback result:', err);
  }
  window.location.replace('/');
})();
