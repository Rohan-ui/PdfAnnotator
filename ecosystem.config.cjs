module.exports = {
  apps: [
    {
      name: 'pdf-annotator',
      script: './node_modules/vite/bin/vite.js',
      args: 'preview --host 127.0.0.1 --port 4173 --strictPort',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};

