# make dev   開発サーバーを起動する
# make html  ブラウザで遊ぶ1枚の HTML を作る（dist/index.html）
# make app   Mac アプリを作る（build/見えない工場.app）
# make dmg   配布用の dmg を作る（build/mienai-koujou.dmg）
#
# make app と make dmg には、macOS と Xcode（または Command Line Tools）が必要。

NAME := 見えない工場
APP := build/$(NAME).app
DMG := build/mienai-koujou.dmg
# vite の出力が動く、いちばん古い macOS（Safari 16.4 と同じ WebKit が入っている）
MACOS := 13.3
SWIFTC := xcrun swiftc -swift-version 5 -O
HTML := dist/index.html
VERSION = $(shell node -p "require('./package.json').version")

.PHONY: dev html app dmg
.DELETE_ON_ERROR:

dev: node_modules
	npm run dev

html: node_modules
	npm run build
	@echo "できました: $(HTML)"

app: html build/mienai-koujou build/icon.icns
	rm -rf "$(APP)"
	mkdir -p "$(APP)/Contents/MacOS" "$(APP)/Contents/Resources"
	cp mac/Info.plist "$(APP)/Contents/Info.plist"
	plutil -replace CFBundleName -string "$(NAME)" "$(APP)/Contents/Info.plist"
	plutil -replace CFBundleShortVersionString -string "$(VERSION)" "$(APP)/Contents/Info.plist"
	plutil -replace CFBundleVersion -string "$(VERSION)" "$(APP)/Contents/Info.plist"
	plutil -replace LSMinimumSystemVersion -string "$(MACOS)" "$(APP)/Contents/Info.plist"
	cp build/mienai-koujou "$(APP)/Contents/MacOS/"
	cp build/icon.icns $(HTML) "$(APP)/Contents/Resources/"
	codesign --force --sign - "$(APP)"
	@echo "できました: $(APP)"

dmg: app
	rm -rf build/dmg "$(DMG)"
	mkdir -p build/dmg
	cp -R "$(APP)" build/dmg/
	ln -s /Applications build/dmg/Applications
	hdiutil create -quiet -volname "$(NAME)" -srcfolder build/dmg -format UDZO "$(DMG)"
	rm -rf build/dmg
	@echo "できました: $(DMG)"

# 依存パッケージの一覧が変わったら、入れ直す
node_modules: package-lock.json
	npm ci
	touch node_modules

# Apple シリコンと Intel の両方で動く形にまとめる
build/mienai-koujou: mac/main.swift Makefile
	mkdir -p build
	$(SWIFTC) -target arm64-apple-macos$(MACOS) mac/main.swift -o build/main-arm64
	$(SWIFTC) -target x86_64-apple-macos$(MACOS) mac/main.swift -o build/main-x86_64
	lipo -create build/main-arm64 build/main-x86_64 -output $@
	rm build/main-arm64 build/main-x86_64

build/icon.icns: mac/icon.swift Makefile
	mkdir -p build
	$(SWIFTC) mac/icon.swift -o build/icon
	build/icon build/icon.iconset
	iconutil --convert icns build/icon.iconset --output $@
	rm -r build/icon build/icon.iconset
