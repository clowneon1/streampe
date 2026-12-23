const testBtn = document.getElementById('btn-test-preview');
if (testBtn) {
  testBtn.addEventListener('click', () => {
    const sample = {
      sender: 'Rahul Kumar',
      amount: '₹500',
      sourceApp: 'Google Pay',
      message: 'Payment received for Coffee',
      timestamp: Date.now()
    };
    if (window.OverlayRenderer) {
      window.OverlayRenderer.triggerAlert(sample);
    }
  });
}
