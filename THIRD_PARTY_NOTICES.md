# Third-party notices

`tools/build.mjs` bundles these packages into `editor/vendor/render.js` (from `src/render.ts`), `editor/vendor/katex-css.js` (KaTeX's stylesheet and fonts), `editor/vendor/mermaid.js` (from `src/mermaid.ts`) and `editor/vendor/live.js` (from `src/live.ts`).

- **jsdiff** (`diff`) 9.0.0, BSD 3-Clause License, Copyright (c) 2009-2015 Kevin Decker. Bundled into `editor/vendor/sync.js` (from `src/sync.ts`). https://github.com/kpdecker/jsdiff
- **marked** 15.0.12, MIT License, Copyright (c) 2018+ MarkedJS contributors, Copyright (c) 2011-2018 Christopher Jeffrey. https://github.com/markedjs/marked
- **highlight.js** 11.12.0, BSD 3-Clause License, Copyright (c) 2006 Ivan Sagalaev and contributors. https://github.com/highlightjs/highlight.js
- **KaTeX** 0.19.1, MIT License, Copyright (c) 2013-2020 Khan Academy and other contributors. https://github.com/KaTeX/KaTeX
- **KaTeX fonts** (embedded in `editor/vendor/katex-css.js`): distributed with KaTeX and derived from the AMS and Computer Modern fonts. KaTeX's font sources state the SIL Open Font License, Version 1.1 (https://openfontlicense.org).
- **Mermaid** 12.2.0, MIT License, Copyright (c) 2014-2022 Knut Sveidqvist. https://github.com/mermaid-js/mermaid
- **Mermaid's own dependencies** are bundled into `editor/vendor/mermaid.js`, among them d3 (ISC and BSD licenses), dagre-d3-es (MIT), DOMPurify (Apache-2.0 or MPL-2.0), khroma (MIT) and lodash-es (MIT). Their licenses are in each package of the Mermaid dependency tree, which `npm ls mermaid` lists.
- **CodeMirror** (`@codemirror/state`, `view`, `commands`, `language`, `lang-markdown`) and **Lezer** (`@lezer/markdown` and related parsers), MIT License, Copyright (C) 2018-2021 by Marijn Haverbeke and others. https://codemirror.net
- **Richdown for Orca** (https://github.com/structworks/richdown-orca), MIT License, Copyright (c) 2026 mytooyo. The image worker in `src/worker` (and `worker.mjs`) follows its design: finding the open file by a fingerprint of its text, reading images in base64 chunks, and the public-address checks for web images.

## jsdiff license

BSD 3-Clause License

Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com>
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
