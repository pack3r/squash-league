// Dodanie pairResults do widoku match-detail
const fs = require('fs');

const filePath = 'server.js';
let content = fs.readFileSync(filePath, 'utf8');

// Znajdź i zamień zapytanie sets
const oldSets = "  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);\n  const notifications";
const newSets = "  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);\n  const pairResults = match.match_type_id === 4 ? db().prepare('SELECT * FROM match_pair_results WHERE match_id = ?').all(match.id) : [];\n  const notifications";

content = content.replace(oldSets, newSets);
console.log('Zaktualizowano zapytanie sets');

// Znajdź i zamień res.render
const oldRender = "    sets,\n    notifications,\n    error,";
const newRender = "    sets,\n    pairResults,\n    notifications,\n    error,";

if (content.includes(oldRender)) {
  content = content.replace(oldRender, newRender);
  console.log('Zaktualizowano res.render');
} else {
  console.log('Nie znaleziono res.render do aktualizacji');
}

fs.writeFileSync(filePath, content);
console.log('Zapisano zmiany');
