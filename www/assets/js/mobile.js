// Mobile-Hinweis: Editor und Workflow sind nur für Desktop-Geräte gedacht.
(function () {
  var el = document.getElementById('mobileNotice');
  if (!el) return;
  var skipped = false;
  try { skipped = sessionStorage.getItem('vylaris.mobileSkip') === '1'; } catch (e) { /* ignorieren */ }
  function small() {
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return window.innerWidth < 900 || (coarse && window.innerWidth < 1100);
  }
  function update() { el.hidden = skipped || !small(); document.body.classList.toggle('mobile-blocked', !el.hidden); }
  document.getElementById('mnSkip').addEventListener('click', function () {
    skipped = true;
    try { sessionStorage.setItem('vylaris.mobileSkip', '1'); } catch (e) { /* ignorieren */ }
    update();
  });
  window.addEventListener('resize', update);
  update();
})();
