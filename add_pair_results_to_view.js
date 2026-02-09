// Dodanie pairResults do widoku match-detail
const fs = require('fs');

const filePath = 'server.js';
let content = fs.readFileSync(filePath, 'utf8');

// Dodaj zapytanie pairResults po linii z sets
const newQuery = `  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);
  const pairResults = match.match_type_id === 4 ? db().prepare('SELECT * FROM match_pair_results WHERE match_id = ?').all(match.id) : [];
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);`;

const oldQuery = `  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);`;

if (content.includes(oldQuery)) {
  content = content.replace(oldQuery, newQuery);
  fs.writeFileSync(filePath, content);
  console.log('Dodano pairResults do server.js');
} else {
  console.log('Nie znaleziono fragmentu do zamiany, próba alternatywna...');
  
  // Spróbuj znaleźć inny wariant
  const altOld = `  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);`;
  
  if (content.includes(altOld)) {
    const altNew = `  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);
  const pairResults = match.match_type_id === 4 ? db().prepare('SELECT * FROM match_pair_results WHERE match_id = ?').all(match.id) : [];
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);`;
    content = content.replace(altOld, altNew);
    fs.writeFileSync(filePath, content);
    console.log('Dodano pairResults (alt) do server.js');
  } else {
    console.log('Nie znaleziono żadnego wariantu do zamiany');
  }
}

// Teraz dodaj pairResults do res.render
const oldRender = `  res.render('match-detail', {
    match,
    messages,
    result,
    sets,
    notifications,
    error,
    user: getUser(req.session.userId),
    season: getCurrentSeason(),
    page: 'match'
  });`;

const newRender = `  res.render('match-detail', {
    match,
    messages,
    result,
    sets,
    pairResults,
    notifications,
    error,
    user: getUser(req.session.userId),
    season: getCurrentSeason(),
    page: 'match'
  });`;

if (content.includes(oldRender)) {
  content = content.replace(oldRender, newRender);
  fs.writeFileSync(filePath, content);
  console.log('Dodano pairResults do res.render');
} else {
  console.log('Nie znaleziono res.render do aktualizacji');
}
