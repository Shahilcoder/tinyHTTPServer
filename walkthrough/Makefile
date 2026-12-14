.PHONY: dev test models audio demo render
MODEL_URL := https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0

dev:
	npx vite

test:
	python3 tts/test_generate.py
	node --test src/lib/*.test.ts

models: models/kokoro-v1.0.onnx models/voices-v1.0.bin
models/%:
	mkdir -p models && curl -fL -o $@ $(MODEL_URL)/$*

# usage: make audio EP=01
audio:
	uv run tts/generate.py $(EP)

demo:
	tools/capture_demo.sh

# usage: make render (all episodes) or make render EP=03 → output/epNN.mp4
render:
	node tools/render.mjs $(EP)
