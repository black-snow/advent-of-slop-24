# The Deep

Day 24 of [Advent of AI Slop](https://advent-of-slop.quesma.com): *Dancing lights*.

A bioluminescent deep-sea light show. Press "wake the deep" and grant the microphone: plankton blink and sparkle with
your sound, the anglerfish's lure swings on the bass, jellyfish pulse on the mids, and now and then eyes open in the
dark or a huge shadow passes. Jellyfish come and go in different shapes, dark shapes lit from
within by sound. Without a microphone the scene breathes on its own.

## Sources

None. Everything is drawn on a canvas at runtime; no external data, pictures or sounds.

## How it was made

- Agent: omp (this repo's assistant)
- Model: julia/swift-qwen4-35b-a3b
- Tokens: not recorded
- One session: concept, a canvas 2D engine (typed-array particle swarm with pre-rendered glow sprites, Web Audio
  analyser split into low/mid/high bands with attack/release smoothing, ambient fallback), and this README.