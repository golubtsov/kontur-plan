.DEFAULT_GOAL := install

.PHONY: setup system-deps deps build install install-local run run-wayland dev test

SYSTEM_PACKAGES := build-essential pkg-config file libgtk-3-dev \
	libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
	libayatana-appindicator3-dev librsvg2-dev

# Системные зависимости для сборки Tauri на Debian/Ubuntu.
setup: system-deps deps

system-deps:
	@set -eu; \
	set --; \
	for package in $(SYSTEM_PACKAGES); do \
		if [ "$$(dpkg-query -W -f='$${Status}' "$$package" 2>/dev/null)" != "install ok installed" ]; then \
			set -- "$$@" "$$package"; \
		fi; \
	done; \
	if [ "$$#" -gt 0 ]; then \
		sudo apt-get install "$$@"; \
	fi

deps:
	rustup target add wasm32-unknown-unknown
	@if [ "$$(wasm-bindgen --version 2>/dev/null)" != "wasm-bindgen 0.2.114" ]; then \
		cargo install wasm-bindgen-cli --version 0.2.114 --locked; \
	fi
	npm ci

build: system-deps deps
	CARGO_TARGET_DIR="$(CURDIR)/target" npm run tauri build -- --bundles deb

install: build
	@set -eu; \
	version=$$(node -p "require('./src-tauri/tauri.conf.json').version"); \
	arch=$$(dpkg --print-architecture); \
	set -- "$(CURDIR)"/target/release/bundle/deb/*_"$${version}_$${arch}".deb; \
	if [ "$$#" -ne 1 ] || [ ! -f "$$1" ]; then \
		echo "Expected exactly one .deb package for $$version ($$arch)" >&2; \
		exit 1; \
	fi; \
	sudo apt-get install --reinstall "$$1"
	python3 scripts/install-local-app.py --sync-existing target/release/kontur-plan

install-local: system-deps deps
	npm run build
	cargo build --locked --release -p kontur-plan --features tauri/custom-protocol
	python3 scripts/install-local-app.py target/release/kontur-plan

run: install
	/usr/bin/kontur-plan

run-wayland: install
	GDK_BACKEND=wayland /usr/bin/kontur-plan

dev: system-deps deps
	npm run tauri dev

test: deps
	cargo test --locked
	npm test

.PHONY: widget-build widget-install
widget-build:
	cargo build --locked --release -p kontur-core --bin kontur-widget

widget-install: widget-build
	python3 scripts/install-dms-widget.py target/release/kontur-widget
