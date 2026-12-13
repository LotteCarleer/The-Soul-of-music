// TIJDELIJKE testdata. Later komen de herinneringen uit de aparte API.
//
// Elke herinnering is één platenhoes (met later een eigen foto en verhaal).
// Herinneringen met dezelfde songId horen bij hetzelfde nummer: dat zijn de
// "andere versies" die rond de platenspeler in de cover flow verschijnen.
//
// Als de API er is, hoeft alleen memoriesForSong() te veranderen.
export const MEMORIES = [
  { id: 'dancing-queen-1', songId: 'dancing-queen', photo: '/images/image.jpg', memory: 'Testherinnering 1' },
  { id: 'dancing-queen-2', songId: 'dancing-queen', photo: null, memory: 'Testherinnering 2' },
  { id: 'dancing-queen-3', songId: 'dancing-queen', photo: null, memory: 'Testherinnering 3' },
  { id: 'dancing-queen-4', songId: 'dancing-queen', photo: null, memory: 'Testherinnering 4' },
  { id: 'bohemian-rhapsody-1', songId: 'bohemian-rhapsody', photo: null, memory: 'Testherinnering 1' },
  { id: 'bohemian-rhapsody-2', songId: 'bohemian-rhapsody', photo: null, memory: 'Testherinnering 2' },
  { id: 'bohemian-rhapsody-3', songId: 'bohemian-rhapsody', photo: null, memory: 'Testherinnering 3' },
  { id: 'papa-1', songId: 'papa', photo: null, memory: 'Testherinnering 1' },
  { id: 'papa-2', songId: 'papa', photo: null, memory: 'Testherinnering 2' },
];

// Alle herinneringen (hoezen) van één nummer. Heeft een nummer er nog geen,
// dan krijgt het één lege hoes, zodat je het toch kunt kiezen.
export function memoriesForSong(songId) {
  const found = MEMORIES.filter((memory) => memory.songId === songId);
  return found.length > 0 ? found : [{ id: songId, songId, photo: null, memory: null }];
}
