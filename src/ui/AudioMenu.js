// Ecran OPTIONS -> AUDIO : deux curseurs (musique / effets), persistés via AudioManager
// (localStorage). Purement DOM, ne connaît que l'API publique d'AudioManager.
export class AudioMenu {
  constructor(audio) {
    this.audio = audio;
    this.musicSlider = document.getElementById('audio-music-volume');
    this.musicValue = document.getElementById('audio-music-value');
    this.sfxSlider = document.getElementById('audio-sfx-volume');
    this.sfxValue = document.getElementById('audio-sfx-value');

    this.musicSlider.value = Math.round(audio.musicVolume * 100);
    this.musicValue.textContent = `${this.musicSlider.value}%`;
    this.sfxSlider.value = Math.round(audio.sfxVolume * 100);
    this.sfxValue.textContent = `${this.sfxSlider.value}%`;

    this.musicSlider.addEventListener('input', () => {
      const v = Number(this.musicSlider.value);
      this.musicValue.textContent = `${v}%`;
      this.audio.setMusicVolume(v / 100);
    });
    this.sfxSlider.addEventListener('input', () => {
      const v = Number(this.sfxSlider.value);
      this.sfxValue.textContent = `${v}%`;
      this.audio.setSfxVolume(v / 100);
    });
    this.sfxSlider.addEventListener('change', () => this.audio.menuSelect());
  }
}
