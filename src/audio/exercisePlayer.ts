import { isFlam, sectionAt, type MetronomeExerciseId, type Section } from './exercises';
import type { ExerciseOutput, FlamencoAudioEngine } from './engine';

export interface ExerciseTick {
  countIn?: number; // 3, 2, 1
  section?: Section;
  beat: number;
  hit: number;
}

interface Cue extends ExerciseTick {
  time: number;
}

const AHEAD = 0.2; // segundos que se programan por adelantado

/** Toca un ejercicio con el mismo sonido de la app. Al pausar se retoma desde el comienzo del tramo. */
export class ExercisePlayer {
  private out: ExerciseOutput | null = null;
  private timer = 0;
  private frame = 0;
  private cues: Cue[] = [];
  private next = 0;
  private section: Section | null = null;
  private beat = 0;
  private countIn = 0;
  private endTime = 0;
  private resumeAt = 0;
  private lastTick = '';

  constructor(
    private engine: FlamencoAudioEngine,
    private id: MetronomeExerciseId,
    public bpm: number,
    public guide: boolean,
    private onTick: (t: ExerciseTick) => void,
    private onEnd: () => void
  ) {}

  play() {
    if (this.out) return;
    this.out = this.engine.openExerciseOutput();
    this.next = this.out.now() + 0.15;
    this.countIn = 3;
    this.beat = 0;
    this.section = null;
    this.endTime = 0;
    this.cues = [];
    this.lastTick = '';
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.frame = requestAnimationFrame(this.draw);
    this.schedule();
  }

  pause() {
    window.clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
    this.out?.close(); // corta también lo ya programado
    this.out = null;
    this.cues = [];
  }

  private schedule() {
    const out = this.out;
    if (!out) return;
    // Si el teléfono se quedó trabado, se corre todo hacia adelante en vez de tocar de golpe lo atrasado
    if (this.next < out.now() - 0.05) this.next = out.now() + 0.1;
    while (!this.endTime && this.next < out.now() + AHEAD) {
      if (this.countIn > 0) {
        out.click(this.next, this.countIn === 1);
        this.cues.push({ time: this.next, countIn: this.countIn, beat: 0, hit: 0 });
        this.countIn--;
        this.next += 60 / this.bpm;
        continue;
      }
      if (!this.section || this.beat >= this.section.beats) {
        this.section = sectionAt(this.id, this.section ? this.section.index + 1 : this.resumeAt);
        this.beat = 0;
        if (!this.section) {
          this.endTime = this.next;
          break;
        }
      }
      const s = this.section;
      const seconds = 60 / this.bpm;
      // Grave en los acentos del compás de 12 (los flams), como en el reloj; en Subdivisiones, en el 1
      out.tick(this.next, this.id === 'soniquete' ? isFlam(this.beat) : this.beat === 0);
      for (let hit = 0; hit < s.perBeat; hit++) {
        const time = this.next + (hit * seconds) / s.perBeat;
        if (this.guide) out.hit(time, hit === 0 ? 0.9 : 0.55);
        this.cues.push({ time, section: s, beat: this.beat, hit });
      }
      this.next += seconds;
      this.beat++;
    }
  }

  private draw = () => {
    const out = this.out;
    if (!out) return;
    const now = out.now();
    let cue: Cue | undefined;
    while (this.cues.length && this.cues[0].time <= now + 0.015) cue = this.cues.shift();
    if (cue) {
      if (cue.section) this.resumeAt = cue.section.index;
      const key = `${cue.countIn}|${cue.section?.index}|${cue.beat}|${cue.hit}`;
      if (key !== this.lastTick) {
        this.lastTick = key;
        this.onTick({ countIn: cue.countIn, section: cue.section, beat: cue.beat, hit: cue.hit });
      }
    }
    if (this.endTime && now >= this.endTime) {
      this.pause();
      this.resumeAt = 0;
      this.onEnd();
      return;
    }
    this.frame = requestAnimationFrame(this.draw);
  };
}
