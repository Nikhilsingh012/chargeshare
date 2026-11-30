const { exec } = require('child_process');
exec('cd "C:\\ev station\\apps\\web" && set VITE_PORT=5173 && set NODE_ENV=development && "node_modules/.bin/vite" --mode development', (error, stdout, stderr) => {
  if (error) {
    console.error('Error:', error.message);
    return;
  }
  console.log('Stdout:', stdout);
  console.error('Stderr:', stderr);
});