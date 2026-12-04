const dictionary = new AR.Dictionary('APRILTAG_16h5');
const labels = [
  'Hombro derecho', 'Hombro izquierdo',
  'Cintura derecha', 'Cintura izquierda',
  'Rodilla derecha', 'Rodilla izquierda',
  'Tobillo derecho', 'Tobillo izquierdo',
  'Manga derecha', 'Manga izquierda',
];
const cards = labels.map((label, index) => {
  const marker = document.createElement('figure');
  marker.className = 'marker';
  marker.innerHTML = '<figcaption>' + (index + 1) + ' · ' + label + '</figcaption>' + dictionary.generateSVG(index);
  marker.querySelector('svg').setAttribute('viewBox', '-1 -1 10 10');
  return marker;
});
document.getElementById('markers').replaceChildren(...cards);
document.getElementById('print').addEventListener('click', () => window.print());
