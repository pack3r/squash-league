// Dodanie trasy do zapisywania wyników par w meczach "Na punkty"
const fs = require('fs');

const filePath = 'server.js';
let content = fs.readFileSync(filePath, 'utf8');

// Znajdź miejsce po trasie /matches/:id/message i dodaj nową trasę
const newRoute = `
// Save pair result for "Na punkty" matches
app.post('/matches/:id/pair-result', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.match_type_id !== 4) {
    return res.status(400).send('Invalid match type');
  }

  const { player_a_id, player_b_id, player_a_sets, player_b_sets } = req.body;

  // Check if user is one of the players
  const userId = req.session.userId;
  const playerIds = [match.player1_id, match.player2_id, match.player3_id, match.player4_id].filter(id => id);
  if (!playerIds.includes(userId)) {
    return res.status(403).send('Not authorized');
  }

  // Convert empty strings to null
  const pSets = player_a_sets === '' || player_a_sets === undefined ? null : parseInt(player_a_sets);
  const oppSets = player_b_sets === '' || player_b_sets === undefined ? null : parseInt(player_b_sets);

  // Upsert the pair result
  const existing = db().prepare(
    'SELECT * FROM match_pair_results WHERE match_id = ? AND player_a_id = ? AND player_b_id = ?'
  ).get(match.id, parseInt(player_a_id), parseInt(player_b_id));

  if (existing) {
    db().prepare(
      'UPDATE match_pair_results SET player_a_sets = ?, player_b_sets = ? WHERE id = ?'
    ).run(pSets, oppSets, existing.id);
  } else {
    db().prepare(
      'INSERT INTO match_pair_results (match_id, player_a_id, player_b_id, player_a_sets, player_b_sets) VALUES (?, ?, ?, ?, ?)'
    ).run(match.id, parseInt(player_a_id), parseInt(player_b_id), pSets, oppSets);
  }

  res.redirect(\`/matches/\${match.id}\`);
});

`;

// Dodaj trasę przed linią z "// API endpoint"
if (content.includes("// API endpoint for polling messages")) {
  content = content.replace("// API endpoint for polling messages", newRoute + "// API endpoint for polling messages");
  fs.writeFileSync(filePath, content);
  console.log('Dodano trasę /matches/:id/pair-result do server.js');
} else {
  console.log('Nie znaleziono miejsca do dodania trasy');
}
