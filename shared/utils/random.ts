// Uniform random number in [0, 1) from the platform CSPRNG
export const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32

// Uniform integer in [min, max)
export const cryptoRandomInt = (min: number, max: number) => min + Math.floor(cryptoRandom() * (max - min))
