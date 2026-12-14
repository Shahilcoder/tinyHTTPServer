.PHONY: clean build run
all: build

clean:
	rm -rf build

build:
	cmake -S . -B build
	cmake --build build -j 8

run:
	./build/tinyhttp 8080
