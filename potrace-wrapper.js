(function(){
  if (typeof window === 'undefined') return;
  function attach() {
    if (typeof window.loadFromCanvas !== 'function') {
      setTimeout(attach, 20);
      return;
    }
    window.Potrace = window.Potrace || {};
    window.Potrace.loadFromCanvas = window.loadFromCanvas;
  }
  attach();
})();
