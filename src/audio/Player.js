// Speelt één liedje tegelijk af.
// Browsers weigeren geluid vóór de eerste klik van de bezoeker (autoplay-regels).
// Daarom roepen we play() alleen aan vanuit een klik.
export class Player {
  constructor() {
    this.audio = new Audio();
  }

  async play(song) {
    this.stop();
    this.audio.src = song.audio; // een nieuwe bron vervangt automatisch het vorige liedje
    try {
      await this.audio.play();
    } catch (error) {
      // AbortError = onderbroken door een ander liedje of door stop(). Dat is normaal.
      if (error.name !== 'AbortError') console.warn(`Kan "${song.title}" niet afspelen:`, error);
    }
  }

  stop() {
    this.audio.pause();
    this.audio.currentTime = 0;
  }
}
