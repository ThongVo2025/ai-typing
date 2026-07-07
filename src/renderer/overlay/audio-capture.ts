// Mic capture pipeline: getUserMedia -> AudioWorklet (Float32 -> Int16 mono
// frames) -> IPC to main, which owns the Deepgram WebSocket.
//
// The worklet source is inlined as a Blob URL so no bundler-specific worklet
// wiring is needed.

const WORKLET_SOURCE = `
class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = [];
    this.samplesPerFrame = 1600; // 100 ms at 16 kHz
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) this.buffer.push(channel[i]);
      while (this.buffer.length >= this.samplesPerFrame) {
        const frame = this.buffer.splice(0, this.samplesPerFrame);
        const pcm = new Int16Array(frame.length);
        for (let i = 0; i < frame.length; i++) {
          const s = Math.max(-1, Math.min(1, frame[i]));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        this.port.postMessage(pcm.buffer, [pcm.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('pcm-processor', PcmProcessor);
`;

export class AudioCapture {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletUrl: string | null = null;

  async start(onChunk: (chunk: ArrayBuffer) => void): Promise<void> {
    if (this.context) return; // already running

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    // Chromium resamples the mic to the context rate for us.
    this.context = new AudioContext({ sampleRate: 16000 });
    this.workletUrl = URL.createObjectURL(
      new Blob([WORKLET_SOURCE], { type: 'application/javascript' }),
    );
    await this.context.audioWorklet.addModule(this.workletUrl);

    const source = this.context.createMediaStreamSource(this.stream);
    this.workletNode = new AudioWorkletNode(this.context, 'pcm-processor');
    this.workletNode.port.onmessage = (e: MessageEvent<ArrayBuffer>) => onChunk(e.data);
    source.connect(this.workletNode);
    // Worklet needs a destination to keep pulling; route to a muted gain node.
    const mute = this.context.createGain();
    mute.gain.value = 0;
    this.workletNode.connect(mute);
    mute.connect(this.context.destination);
  }

  async stop(): Promise<void> {
    this.workletNode?.port.close();
    this.workletNode?.disconnect();
    this.workletNode = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    if (this.context) {
      await this.context.close().catch(() => undefined);
      this.context = null;
    }
  }
}
