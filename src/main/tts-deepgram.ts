import { DeepgramClient } from '@deepgram/sdk';

/** Synthesize speech via Deepgram Aura-2. Returns a complete WAV file buffer. */
export async function synthesize(apiKey: string, text: string, voice: string): Promise<Buffer> {
  const client = new DeepgramClient({ apiKey });
  const response = await client.speak.v1.audio.generate(
    {
      text,
      model: voice,
      encoding: 'linear16',
      container: 'wav',
    },
    { timeoutInSeconds: 15 },
  );
  const bytes = await response.arrayBuffer();
  return Buffer.from(bytes);
}
