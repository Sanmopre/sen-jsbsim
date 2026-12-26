// Hands the sound of the microphone to hearing.js, a piece at a time.
registerProcessor('capture', class extends AudioWorkletProcessor {
    process([[sound]]) {
        if (sound) this.port.postMessage(sound.slice());
        return true;
    }
});
