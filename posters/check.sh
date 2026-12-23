npx tsc --noEmit --target ES2020 --module ESNext --moduleResolution bundler --lib ES2020,DOM,DOM.Iterable --strict --skipLibCheck --types vite/client posters/*.ts 2>&1 | grep -v "npm " | head -20
