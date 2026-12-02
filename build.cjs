// Run beside feature/: node build.cjs /path/to/Bilibili-Evolved
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

async function main() {
  if (process.argv.length !== 3) throw new Error('Usage: node build.cjs <Bilibili-Evolved checkout>')
  const host = fs.realpathSync(process.argv[2])
  const commit = execFileSync('git', ['-C', host, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  if (commit !== '86598db6945f9022816bc143d3eafb2952464129') throw new Error('Unexpected host commit: ' + commit)
  const src = './registry/lib/components/'
  const id = 'live/prediction'
  const staged = path.join(host, src, id)
  const source = path.join(__dirname, 'feature')
  const files = ['index.ts', 'index.md', 'model.ts', 'PredictionPanel.vue', 'prediction.scss']
  const inputs = files.map(file => fs.readFileSync(path.join(source, file)))
  const license = fs.readFileSync(path.join(__dirname, 'LICENSE'), 'utf8').replace(/\r\n?/g, '\n').trimEnd()
  if (!license || license.includes('*/')) throw new Error('Invalid license for bundle header.')
  const localRequire = createRequire(path.join(host, 'package.json'))
  process.chdir(host)
  localRequire('tsx/cjs')
  const { buildByEntry } = localRequire('./registry/webpack/config.ts')
  const webpack = localRequire('webpack')

  // Never overwrite someone else's staged feature when pointed at a working checkout.
  const reuse = fs.existsSync(staged)
  if (reuse && (fs.readdirSync(staged).length !== files.length ||
    !files.every((file, i) => fs.existsSync(path.join(staged, file)) &&
      inputs[i].equals(fs.readFileSync(path.join(staged, file)))))) {
    throw new Error('Existing host component differs from feature/. Use a clean checkout.')
  }
  const created = []
  if (!reuse) fs.mkdirSync(staged)
  try {
    if (!reuse) files.forEach((file, i) => {
      const dest = path.join(staged, file)
      fs.writeFileSync(dest, inputs[i], { flag: 'wx' })
      created.push(dest)
    })
    const config = buildByEntry({ src, type: 'component', entry: src + id + '/index.ts' })
    // The host points maps to its own CDN. This third-party bundle has no public map.
    config.plugins = config.plugins.filter(plugin => !(plugin instanceof webpack.SourceMapDevToolPlugin))
    const compiler = webpack(config)
    try {
      const stats = await new Promise((resolve, reject) => compiler.run((e, s) => e ? reject(e) : resolve(s)))
      console.log(stats.toString({ all: false, assets: true, errors: true, warnings: true, timings: true }))
      if (stats.hasErrors()) throw new Error('Webpack compilation failed.')
    } finally {
      await new Promise((resolve, reject) => compiler.close(e => e ? reject(e) : resolve()))
    }
    const js = fs.readFileSync(path.join(config.output.path, id + '.js'), 'utf8')
    if (/sourceMappingURL|sourcesContent/.test(js)) throw new Error('Unexpected source map in release bundle.')
    const out = path.join(__dirname, 'dist', 'live-prediction.js')
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, '/*!\n' + license + '\n*/\n' + js)
    console.log(out)
  } finally {
    for (const file of created) fs.unlinkSync(file)
    if (!reuse) fs.rmdirSync(staged)
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
