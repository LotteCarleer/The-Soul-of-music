// De brug tussen de 3D-wereld en de Vue-app.
//
// De 3D-wereld zit in een iframe in de Vue-app. Dat zijn twee aparte websites, dus ze
// kunnen niet in elkaars code. Met postMessage kunnen ze elkaar wel berichten sturen.
// Elk bericht ziet er zo uit: { type: 'scene:ready', data: ... }
//
//   send('scene:ready');                      // bericht naar de Vue-app
//   on('een:bericht', (data) => { ... });     // luisteren naar de Vue-app

const appOrigin = readAppOrigin(import.meta.env.VITE_APP_URL);

// Zonder iframe is window.parent gewoon het venster zelf. Dan is er geen Vue-app.
const inIframe = window.parent !== window;

// Stuurt een bericht naar de Vue-app. Zonder iframe of zonder adres gebeurt er niets.
export function send(type, data) {
  if (!inIframe || !appOrigin) return;
  // Met appOrigin erbij geeft de browser het bericht alleen af als de pagina rond
  // het iframe echt onze Vue-app is.
  window.parent.postMessage({ type, data }, appOrigin);
}

// Voert callback(data) uit bij elk bericht van dit type.
// Geeft een functie terug waarmee je weer stopt met luisteren.
export function on(type, callback) {
  const listener = (event) => {
    // Elke website kan berichten sturen. We aanvaarden alleen die van onze Vue-app.
    if (!inIframe || !appOrigin) return;
    if (event.origin !== appOrigin || event.source !== window.parent) return;
    if (event.data?.type === type) callback(event.data.data);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

// Haalt het "origin" uit een adres: http://localhost:5173/pagina → http://localhost:5173.
// event.origin heeft nooit een pad of een / op het einde, dus zo kunnen we ze vergelijken.
function readAppOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    console.warn(
      '[bridge] VITE_APP_URL ontbreekt of is ongeldig: geen berichten van of naar de Vue-app. ' +
        'Kopieer .env.example naar .env en herstart Vite.',
    );
    return null;
  }
}
