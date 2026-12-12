// Loads the right preview player into the locked Play frame: play-frame.html#3d, #physics or #3d-physics.
(function () {
  var h = location.hash.slice(1);
  var name = { '3d': '-3d', physics: '-physics', '3d-physics': '-3d-physics' }[h] || '';
  var s = document.createElement('script');
  s.src = 'player/roar-preview' + name + '.js';
  document.body.appendChild(s);
})();
