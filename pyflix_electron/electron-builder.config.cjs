const build = require('./package.json').build;
const path = require('path');

if (process.env.PYFLIX_BUILD_ROOT) {
  const root = process.env.PYFLIX_BUILD_ROOT;
  build.directories = { ...build.directories, output: path.join(root, 'dist') };
  build.extraResources = build.extraResources.map(resource =>
    resource.to === 'backend'
      ? { ...resource, from: path.join(root, 'backend-build', 'dist', 'pyflix-backend') }
      : resource
  );
}

module.exports = build;
