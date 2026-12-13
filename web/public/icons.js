/* Material Symbols subset (Apache-2.0) - loaded inline */
(function(){
  const sprite = document.getElementById('icon-sprite');
  if (!sprite) {
    fetch('/icons.svg').then(r => r.text()).then(svg => {
      document.body.insertAdjacentHTML('beforeend', svg);
    });
  }
})();
