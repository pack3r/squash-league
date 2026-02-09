// Dodanie pairResults do res.render
const fs = require('fs');

const filePath = 'server.js';
let content = fs.readFileSync(filePath, 'utf8');

// Dodaj pairResults do res.render po sets
const oldRender = `    sets,
    notifications,
    error,`;
const newRender = `    sets,
    pairResults,
    notifications,
    error,`;

if (content.includes(oldRender)) {
  content = content.replace(oldRender, newRender);
  fs.writeFileSync(filePath, content);
  console.log('Dodano pairResults do res.render');
} else {
  console.log('Nie znaleziono fragmentu do zamiany');
}
