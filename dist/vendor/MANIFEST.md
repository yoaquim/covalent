# Vendored third-party assets

Every JavaScript and CSS asset the viewer loads at runtime lives in this directory.
`dist/index.html` references only these local files; there are **no runtime requests to
cdn.jsdelivr.net, cdnjs.cloudflare.com, or any other third-party host**.

The directory lives under `dist/` (not the repo root) because Tauri only bundles what is
under `build.frontendDist` (`../dist` in `src-tauri/tauri.conf.json`).

Layout: `vendor/<package>/<version>/<files>`. Each package directory carries its upstream
`LICENSE` file. Upstream license headers inside the files are untouched (KaTeX's and
Mermaid's minified bundles ship without a header upstream, so none is present here either).

## Provenance

Every file was extracted **unmodified** from the package's tarball on the npm registry.
The tarball's sha512 was checked against the `dist.integrity` value published by the
registry before extraction. No file was fetched from a CDN.

| Package | Version | npm package | License | Registry tarball | Tarball integrity (registry `dist.integrity`, verified) |
|---|---|---|---|---|---|
| katex | 0.16.11 | `katex` | MIT | https://registry.npmjs.org/katex/-/katex-0.16.11.tgz | `sha512-RQrI8rlHY92OLf3rho/Ts8i/XvjgguEjOkO1BEXcU3N8BqPpSzBNwV/G0Ukr+P/l3ivvJUE/Fa/CwbS6HesGNQ==` |
| marked | 18.0.11 | `marked` | MIT | https://registry.npmjs.org/marked/-/marked-18.0.11.tgz | `sha512-HnslJfsZkRPBDJRHvVtAaWlZHEpSu7u8LgQuJCELjRKuWR+hpq4A7sLq3p8HaI9ypVoXDXxV34CsQJEe1+J5Aw==` |
| mermaid | 11.17.2 | `mermaid` | MIT | https://registry.npmjs.org/mermaid/-/mermaid-11.17.2.tgz | `sha512-V6K3C8EBdEsPFZXSKMJe6ppQOENxuHARr9GvHX4hh47lAbhMRD9qf4oEK7LoaRQxULMa80/qt5gHO73aCleBBg==` |
| highlight.js | 11.11.1 | `@highlightjs/cdn-assets` | BSD-3-Clause | https://registry.npmjs.org/@highlightjs/cdn-assets/-/cdn-assets-11.11.1.tgz | `sha512-VEPdHzwelZ12hEX18BHduqxMZGolcUsrbeokHYxOUIm8X2+M7nx5QPtPeQgRxR9XjhdLv4/7DD5BWOlSrJ3k7Q==` |
| dompurify | 3.5.3 | `dompurify` | MPL-2.0 OR Apache-2.0 | https://registry.npmjs.org/dompurify/-/dompurify-3.5.3.tgz | `sha512-9BxfUHwd3IaEyVPtuPJtby9zT4rMmVY3KRJ3AloWZvEa2l1poVqHB+fknyv8ySOWDfNFXays4eEzqNP2/uesxQ==` |
| github-markdown-css | 5.8.1 | `github-markdown-css` | MIT | https://registry.npmjs.org/github-markdown-css/-/github-markdown-css-5.8.1.tgz | `sha512-8G+PFvqigBQSWLQjyzgpa2ThD9bo7+kDsriUIidGcRhXgmcaAWUIpCZf8DavJgc+xifjbCG+GvMyWr0XMXmc7g==` |

## Files

Path is relative to `dist/vendor/`. "Tarball path" is the file's location inside the npm
tarball (under `package/`). "Replaced CDN URL" is what `dist/index.html` loaded before vendoring.

### katex 0.16.11

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `katex.min.css` | `dist/katex.min.css` | `717bc9ae7853b61f0f76455dddf0ecd4f527a783f42de2ac24684899c1c46258` | https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css |
| `katex.min.js` | `dist/katex.min.js` | `e6bfe5deebd4c7ccd272055bab63bd3ab2c73b907b6e6a22d352740a81381fd4` | https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js |
| `fonts/* (60 files)` | `dist/fonts/*` | `see table below` | https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/* (loaded by katex.min.css) |
| `LICENSE` | `LICENSE` | `766ccc1f306c885aa45542a9846bbd0a505b27a0374f146778171c2254ce18e3` |  |

### marked 18.0.11

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `marked.umd.js` | `lib/marked.umd.js` | `69451c8541c9c1e7a4bf3ffc6f73c4d89633de92bfbe3e484dfe182ef8091f88` | https://cdn.jsdelivr.net/npm/marked/marked.min.js (unpinned; resolved to 18.0.11) |
| `LICENSE` | `LICENSE` | `8e3a3f82f59a60958f56ca08f445647c32a4733dc7ca6c2c46f6eb898471ab9c` |  |

### mermaid 11.17.2

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `mermaid.min.js` | `dist/mermaid.min.js` | `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8` | https://cdn.jsdelivr.net/npm/mermaid/dist/mermaid.min.js (unpinned; resolved to 11.17.2) |
| `LICENSE` | `LICENSE` | `ec9fb67dcb25eccc416ed56e1aab819222c805a2a4bfe4cb19e7556bf2ffde80` |  |

### highlight.js 11.11.1

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `highlight.min.js` | `highlight.min.js` | `c4a399dd6f488bc97a3546e3476747b3e714c99c57b9473154c6fb8d259b9381` | https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/highlight.min.js |
| `styles/github.min.css` | `styles/github.min.css` | `3a9a5def8b9c311e5ae43abde85c63133185eed4f0d9f67fea4b00a8308cf066` | https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/styles/github.min.css |
| `styles/github-dark.min.css` | `styles/github-dark.min.css` | `9f208d022102b1d0c7aebfecd8e42ca7997d5de636649d2b31ea63093d809019` | https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/styles/github-dark.min.css |
| `LICENSE` | `LICENSE` | `6c081431591d9df696c82dc598fe1423765b8a299b200ed00b281afd0f64c490` |  |

### dompurify 3.5.3

Sanitizes rendered Markdown before it enters the page. Added directly from npm (it never had a CDN URL);
`purify.min.js` is also byte-identical to `dist/purify.min.js` at the upstream `3.5.3` git tag.

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `purify.min.js` | `dist/purify.min.js` | `67e92273428249a5085fb71928eb3f15f05953acb6c711d40ae7df8fa985f09f` | (none: new dependency) |
| `LICENSE` | `LICENSE` | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |  |
| `LICENSE-MPL` | `LICENSE-MPL` | `fab3dd6bdab226f1c08630b1dd917e11fcb4ec5e1e020e2c16f83a0a13863e85` |  |

### github-markdown-css 5.8.1

| File | Tarball path | sha256 | Replaced CDN URL |
|---|---|---|---|
| `github-markdown-light.css` | `github-markdown-light.css` | `a1a198514565120cb1660fcb4583e3eaa00d84294ef8cf989d6c6aa7ffc0e1c0` | https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.8.1/github-markdown-light.min.css |
| `github-markdown-dark.css` | `github-markdown-dark.css` | `a147b7b29753ef78c807d3b7921de2eb9f9165c59b16db3848236a5599f50f1b` | https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.8.1/github-markdown-dark.min.css |
| `LICENSE` | `license` | `5c932d88256b4ab958f64a856fa48e8bd1f55bc1d96b8149c65689e0c61789d3` |  |

#### KaTeX fonts (`katex/0.16.11/fonts/`)

Referenced by relative `url(fonts/...)` rules in `katex.min.css`; extracted from `package/dist/fonts/`.

| File | sha256 |
|---|---|
| `KaTeX_AMS-Regular.ttf` | `68534840bcfdd2bffb6f0e8deb48684dd01e7f04ea2813267577afb906de1d13` |
| `KaTeX_AMS-Regular.woff` | `30da91e84c893f875e252689faebdc590b2871145e8adc7f9a9d4dbd8ce0b251` |
| `KaTeX_AMS-Regular.woff2` | `0cdd387c9590a1a9f9794560022dbb59654a7d86f187aa0c81495ad42d3a7308` |
| `KaTeX_Caligraphic-Bold.ttf` | `07d8e303ce4fc12b4bb54f1004170dd190a1f3db45d400fe68060df3e0897268` |
| `KaTeX_Caligraphic-Bold.woff` | `1ae6bd7475590e97e7f145a89e09ccde322f7a6bc0b91607b1c8b8ee28290fed` |
| `KaTeX_Caligraphic-Bold.woff2` | `de7701e42cf1f4cf0b766c03fb27977207eee2f4fd5d76fa82188406da43ea4c` |
| `KaTeX_Caligraphic-Regular.ttf` | `ed0b74372feefcbb9c0666b2e210da37b7e49fa7fbbf3eeb11db5f693dacfbb7` |
| `KaTeX_Caligraphic-Regular.woff` | `3398dd02302557a793f2863f88e02d96ce10df2abffa07c8e9fa90775116e65c` |
| `KaTeX_Caligraphic-Regular.woff2` | `5d53e70ad607c2352162dec9e0923fb54ecdafaccbf604cd8dcf7d00facb989b` |
| `KaTeX_Fraktur-Bold.ttf` | `9163df9c7122432e6495b4229fa9071cf9ae86a758ae5efc4924ec2e1a6dbce1` |
| `KaTeX_Fraktur-Bold.woff` | `9be7ceb88004ab8ad124082246fbfcca4091e36385d4ec6ed1df67375dad50fb` |
| `KaTeX_Fraktur-Bold.woff2` | `74444efd593c005e3f4573b44524704c0af0a937fe911cca9e94068d0d140d3f` |
| `KaTeX_Fraktur-Regular.ttf` | `1e6f9579e90e2cac37f8f60a597c436e075c114385652b7cbeb0dec0421291b3` |
| `KaTeX_Fraktur-Regular.woff` | `5e28753be717dac97f559f49bc10be9cf3c124ddcabda6659d11cb68febc6463` |
| `KaTeX_Fraktur-Regular.woff2` | `51814d270d06ff0255dba0799994fa4d8c84d11f09951d47595f4abb1f3602dc` |
| `KaTeX_Main-Bold.ttf` | `138ac28d1663b3037e9c5f52371fa5c63d8324f4a38d22cd573e6ea3a3fd0cf8` |
| `KaTeX_Main-Bold.woff` | `c76c5d696297d51b9cb1639c7da4334f0e7dec81b42b11213b5e25ef671bb822` |
| `KaTeX_Main-Bold.woff2` | `0f60d1b897938ec918c8ce073092411baf9438f6739465693ff18b0f9d20b021` |
| `KaTeX_Main-BoldItalic.ttf` | `70ee1f64a20f2048c21940ef46d0144fd215baa953ca69afd1e31e98544f708f` |
| `KaTeX_Main-BoldItalic.woff` | `a6f7ec0d846ac7ad975adb8959c37ed49b94acbc4ae436db9ce9e20287e4a64c` |
| `KaTeX_Main-BoldItalic.woff2` | `99cd42a3c072d918f2f44984a807cf7aa16e13545fd0875fc07c6c65f99e715b` |
| `KaTeX_Main-Italic.ttf` | `0d85ae7cc30f23790a7f1a58c4a112fdca8aae769b6ba11429af1d98b1b6cb3a` |
| `KaTeX_Main-Italic.woff` | `f1d6ef86f3b11a528bd5185199bd2443ecb2b0dead96d88674b5a2c12be24bdf` |
| `KaTeX_Main-Italic.woff2` | `97479ca6cce906abc961ecac96faa5f9ca2e61b8e7670d475826bcdee9a7c267` |
| `KaTeX_Main-Regular.ttf` | `d0332f52868370fd83ae7fa46470f90c8f2eab2fcf12bc4f88080b340c95a830` |
| `KaTeX_Main-Regular.woff` | `c6368d87e8a1a3a5d337623d83d8dc4b868f242a9ad476237d6f8d1e0f168cdc` |
| `KaTeX_Main-Regular.woff2` | `c2342cd8b869e01752a9321dc17213fc40d4d04c79688c1d43f2cf316abd7866` |
| `KaTeX_Math-BoldItalic.ttf` | `f9377ab0271cda59af24bcffbd46a4d0c8a3572ffafdbb38de2ad5ea7b0d5ee5` |
| `KaTeX_Math-BoldItalic.woff` | `850c0af5c2238497febaf5e461d880bf458c341f42f4f330f1b1ab5698b1998e` |
| `KaTeX_Math-BoldItalic.woff2` | `dc47344dbb6cb5b655c8460d561f4df5f501b90c804ad3c6cec65fe322351ab1` |
| `KaTeX_Math-Italic.ttf` | `08ce98e51b04d58945a301e639e02b6998af29fdfd61a7b8afdd07bbfc479d4a` |
| `KaTeX_Math-Italic.woff` | `8a8d244581371912b8f3f5a23e2437cb2a59cd9bcaebb0346e722c05737a2571` |
| `KaTeX_Math-Italic.woff2` | `7af58c5ec8f132a2ddde9027c6d7814decce4d3b822a11192a42a20e2e973264` |
| `KaTeX_SansSerif-Bold.ttf` | `1ece03f79f95277d57dc7f6b435a74e1379b0d46104a8530286b60ff49369ea0` |
| `KaTeX_SansSerif-Bold.woff` | `ece03cfd83e22c212cdef66feb8442d25a083beb988db3f1883f3f9738d750ba` |
| `KaTeX_SansSerif-Bold.woff2` | `e99ae51144bf1232efcc1bfe5add36262c6866b0faab24fa75740e1b98577a62` |
| `KaTeX_SansSerif-Italic.ttf` | `3931dd81faed86ba021bb2bbdc36f5bed9a38d6b4f4077aca59b265aa1b02083` |
| `KaTeX_SansSerif-Italic.woff` | `91ee67500cc0129aa0ace3ac5c61ff1692102f0f31d02b69347fba35dcb75bf2` |
| `KaTeX_SansSerif-Italic.woff2` | `00b26ac825e2095056396e0553b8ac26d3f8ad158c3826e28b4c45b385c4714a` |
| `KaTeX_SansSerif-Regular.ttf` | `f36ea897e19f4a2e571d1e900e4e3710e438deb05a842486045ba0a3e616a4ad` |
| `KaTeX_SansSerif-Regular.woff` | `11e4dc8a6471ff6d6ee561d53d10fde8f7489e798257ff449c5d37c197435605` |
| `KaTeX_SansSerif-Regular.woff2` | `68e8c73ef42afd3ccec58bf0fba302cce448938e7fc020a5e31f8a952eee1342` |
| `KaTeX_Script-Regular.ttf` | `1c67f068fea8bb09bf099c088b1cf64bd27516a6e07f4684344873564bb66a67` |
| `KaTeX_Script-Regular.woff` | `d96cdf2b3bdd4d64a8fd5f74a4c467f123a8a73931cd435889f08ffaf9bf947a` |
| `KaTeX_Script-Regular.woff2` | `036d4e95149b69ff9bcc0cd55771efeb25ffa3947293e69acd78d5ac328c684b` |
| `KaTeX_Size1-Regular.ttf` | `95b6d2f1a50173bfedb8c63e1d1c99b10427d0a4df4201cb44513b226951a22b` |
| `KaTeX_Size1-Regular.woff` | `c943cc986384f59e86bea5fd7dc50a9c4dfe567a7c05eb40d6790720dead97c9` |
| `KaTeX_Size1-Regular.woff2` | `6b47c40166b6dbe21a5dfca7718413f2147fd2399be1ba605d8ad39cedf25dfe` |
| `KaTeX_Size2-Regular.ttf` | `a6b2099fb555c60e3a0db3a08842ebf1d732c6eb4e4bf44913613bed4fc4e39b` |
| `KaTeX_Size2-Regular.woff` | `2014c523c3210bcc166648c4d4cc57f05b747df07a24277bf71c51e67dc79e3d` |
| `KaTeX_Size2-Regular.woff2` | `d04c54219f9eaec6d4d4fd42dfb28785975a4794d6b2fc71e566b9cd6db842dd` |
| `KaTeX_Size3-Regular.ttf` | `500e04d54f0d51666332c9d2089aa803be22aa878eca539e59fa53c6e522b082` |
| `KaTeX_Size3-Regular.woff` | `6ab6b62e9b62dae2c00dd90f791bd10950be0ecc3490d7d6045f51c2e8fe0949` |
| `KaTeX_Size3-Regular.woff2` | `73d591271b1604960cb10bb90fee021670af7297017e0e98480b332d11f51995` |
| `KaTeX_Size4-Regular.ttf` | `c647367d1dd4e162468717d020e1fc0f1dc5c26ebfdffbe55261713bf88c5877` |
| `KaTeX_Size4-Regular.woff` | `99f9c6750b489c9462bf04900bd3f939df9b829339daaaaa99ef5495cdddea58` |
| `KaTeX_Size4-Regular.woff2` | `a4af7d414440a1c1790825cfb700cf9cf43b0f2c4b04f0ebc523011ad9853ec0` |
| `KaTeX_Typewriter-Regular.ttf` | `f01f3e87d9c6a61c0c081ceb577abd864eb00a612f7ac1620dd6915fad2ef5aa` |
| `KaTeX_Typewriter-Regular.woff` | `e14fed02b1aba7ce9f5afd5844b5d0321b22351febc720e0de8b8723527609f7` |
| `KaTeX_Typewriter-Regular.woff2` | `71d517d67827787cfabdf186914cc3358eda539e37931941f2b2fd4a21f68c0b` |

## Notes on what changed versus the CDN references

- **Unpinned references were pinned.** `index.html` previously loaded `npm/marked/marked.min.js`
  and `npm/mermaid/dist/mermaid.min.js` with no version, so jsDelivr served whatever the npm
  `latest` dist-tag pointed at. At vendoring time (2026-09-04) that was marked 18.0.11
  (published 2026-08-24) and mermaid 11.17.2 (published 2026-08-25). Those exact versions are
  vendored.
- **marked:** the npm package no longer ships a root `marked.min.js`; jsDelivr's `marked.min.js`
  URL is a CDN-side alias/minification of the UMD build. The upstream file, `lib/marked.umd.js`
  (the file marked's own README tells you to load from jsDelivr), is vendored unmodified. It is
  not minified (44 KB); the app has no build step and loads it from disk, so size is irrelevant.
- **github-markdown-css:** the npm package ships only unminified CSS; the `.min.css` files on
  cdnjs are produced by cdnjs's own minifier and have no upstream equivalent to verify against.
  The upstream unminified `github-markdown-light.css` / `github-markdown-dark.css` are vendored.
- **highlight.js:** cdnjs mirrors the `@highlightjs/cdn-assets` npm package (the pre-built CDN
  bundle with the common-language set), so that package, not `highlight.js`, is the source.
- No SRI `integrity` attributes existed on the old references, so there was nothing to carry over.
  Tauri serves `dist/` from the app bundle, so SRI adds nothing; none was added.

## Verifying

```bash
# Re-check every vendored file against this manifest
cd dist/vendor && grep -E '^\| `' MANIFEST.md >/dev/null  # (hashes are in the tables above)
find . -type f ! -name MANIFEST.md | sort | xargs sha256sum

# Re-derive from the registry (e.g. for katex)
curl -sO https://registry.npmjs.org/katex/-/katex-0.16.11.tgz
echo "sha512-$(openssl dgst -sha512 -binary katex-0.16.11.tgz | base64 -w0)"   # must equal the integrity above
tar xzf katex-0.16.11.tgz && diff package/dist/katex.min.js dist/vendor/katex/0.16.11/katex.min.js
```

`tests/frontend.test.mjs` fails if `index.html` references any remote host, any referenced
file is missing, any vendor path lacks a version directory, a KaTeX font is missing, or a
package directory lacks a LICENSE.

## Updating a package

1. Download the new version's tarball from `https://registry.npmjs.org/<pkg>/-/<pkg>-<ver>.tgz`
   and confirm its sha512 matches the registry's `dist.integrity` for that version.
2. Extract the needed files into a new `vendor/<package>/<new-version>/` directory, including
   `LICENSE` (and `fonts/` for KaTeX).
3. Point `dist/index.html` at the new directory and delete the old one.
4. Update the tables in this file and run `npm test`.
