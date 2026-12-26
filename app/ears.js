// Understands speech on this computer, without the internet: sherpa-onnx with the model Canary 180M Flash of NVIDIA, which is in the folder speech.
// Electron has no speech recognition of its own.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { OfflineRecognizer } = createRequire(import.meta.url)('sherpa-onnx-node');
const folder = process.argv[2], RATE = 16000, MARGIN = 0.4 * RATE; // the model misses words without some silence around them
const HISS = 0.001; // not to be heard. In complete silence, as noise suppression leaves it, the model guesses: "two hundred and seventy seven" for "two seven zero"

const settings = language => ({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
        canary: { encoder: join(folder, 'encoder.int8.onnx'), decoder: join(folder, 'decoder.int8.onnx'), srcLang: language, tgtLang: language, usePnc: 1 },
        tokens: join(folder, 'tokens.txt'), numThreads: 2, provider: 'cpu',
    },
});
let language = 'en';
const recognizer = new OfflineRecognizer(settings(language));

process.parentPort.on('message', ({ data: { id, samples, language: wanted } }) => {
    try {
        if (wanted !== language) recognizer.setConfig(settings(language = wanted));
        const padded = new Float32Array(samples.length + 2 * MARGIN), stream = recognizer.createStream();
        padded.set(samples, MARGIN);
        for (let i = 0; i < padded.length; ++i) padded[i] += HISS * (2 * Math.random() - 1);
        stream.acceptWaveform({ sampleRate: RATE, samples: padded });
        recognizer.decode(stream);
        process.parentPort.postMessage({ id, text: recognizer.getResult(stream).text.trim() });
    } catch (error) {
        process.parentPort.postMessage({ id, error: error.message });
    }
});
