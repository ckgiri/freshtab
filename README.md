# freshtab

[![npm version](https://img.shields.io/npm/v/freshtab)](https://www.npmjs.com/package/freshtab)
[![license](https://img.shields.io/npm/l/freshtab)](LICENSE)

You deploy. Someone still has the old version open. They click a button, the browser asks for `chunk-4f2a.js`, and that file no longer exists. The button does nothing and your error log says `ChunkLoadError`.

freshtab notices the deploy and reloads the tab, but never while the person has unsaved text on the page.

No dependencies. Works with any framework.

```bash
npm install freshtab
```

```js
import { watchDeploys } from 'freshtab';

watchDeploys();
```

## What it does

| Situation | Result |
|---|---|
| New deploy, tab in the background | Reloads |
| New deploy, person is using the tab | Waits until they switch away |
| An old script or stylesheet fails to load after a deploy | Reloads right away |
| A script fails but nothing was deployed, such as a blocked ad | Nothing |
| Text typed in a form, or video or audio playing | Waits |

Each new version reloads a tab at most once, so a cached old page can't cause a loop.

## Finding out about a deploy

With no options, freshtab fetches the page the person opened every 5 minutes and compares its script and stylesheet file names. This needs file names that change with their content, which Next.js, Vite and webpack produce by default.

A version file is lighter and more exact. Publish a text file with the build's version and pass the same value to the page:

```js
watchDeploys({ version: '4f2a91c' }); // compared with /version.txt
```

### Next.js

```js
// next.config.mjs
import { execSync } from 'node:child_process';

export default {
  env: { NEXT_PUBLIC_VERSION: execSync('git rev-parse HEAD').toString().trim() },
};
```

```js
// app/version.txt/route.js
export const dynamic = 'force-static';
export const GET = () => new Response(process.env.NEXT_PUBLIC_VERSION);
```

```jsx
// app/fresh-tab.jsx, rendered in app/layout.jsx
'use client';
import { useEffect } from 'react';
import { watchDeploys } from 'freshtab';

export function FreshTab() {
  useEffect(() => {
    const watcher = watchDeploys({ version: process.env.NEXT_PUBLIC_VERSION });
    return () => watcher.stop();
  }, []);
  return null;
}
```

## Ask before reloading

Pass `onUpdate` to show your own message. Automatic reloads are then off.

```js
watchDeploys({
  onUpdate: ({ reload }) => showToast('A new version is ready', { action: reload }),
});
```

## Options

| Option | Default | Meaning |
|---|---|---|
| `version` | none | Version this page was built from |
| `url` | `/version.txt` with `version`, otherwise the current page | Address to check |
| `getVersion` | none | Your own function that returns the live version |
| `interval` | `300000` | Milliseconds between checks |
| `isBusy` | none | Return `true` to hold back a reload, for example during an upload |
| `onUpdate` | none | Called once per new version with `version`, `reason` and `reload` |

`watchDeploys` returns:

- `saved()`: call it after saving a form that stays on the page
- `loadFailed()`: call it when your code catches a failed `import()`
- `check()`: checks now and resolves to `true` if a newer version is live
- `reload()`: reloads now
- `stop()`: stops watching

## Good to know

- A field counts as unsaved from the first keystroke until it is emptied, reset, removed from the page, or you call `saved()`. Submitting does not count, because a submit can fail.
- Add `data-freshtab-ignore` to fields that don't matter, such as a search box.
- `React.lazy` hides native `import()` errors from the browser, and Safari never reports them. In those cases, call `loadFailed()` from your error boundary or `catch`. Next.js, webpack and Vite builds report failed files without this.
- During a rolling deploy, old and new servers answer at the same time. Use `version`, and update the version file last.

## Tests

The tests pass in Edge, Chrome, Firefox and WebKit, the engine Safari uses. Version 1.0.0 was also checked by replacing one Next.js 16 build with another while a tab was open.

`npm test` uses an installed copy of Edge. Set `BROWSER` to `chrome`, `firefox` or `webkit` for the others. Firefox and WebKit need `npx playwright-core install firefox webkit` first.

## Contributing

Report problems in [issues](https://github.com/ckgiri/freshtab/issues). Include the browser, the build tool and what the network tab shows.

## License

[MIT](LICENSE)
