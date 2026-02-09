const fs = require('fs');
let t = fs.readFileSync('server.js', 'utf8');

// Fix match type handling in POST /matches/new
t = t.replace(
  /if \(isRanking && !season\) \{/,
  `// Points matches don't require a season
    const isPoints = match_type === 'points';
    if ((isRanking || isPoints) && !season) {
      return res.render('match-new', {
        season: getCurrentSeason(),
        user,
        error: 'Brak aktywnego sezonu. Tylko mecze towarzyskie moga byc tworzone bez sezonu.',
        page: 'new-match'
      });
    }`
);

// Remove the duplicate error block
t = t.replace(
  /if \(isRanking && !season\) \{[\s\S]*?page: 'new-match'[\s\S]*?\}[\s\S]*?try \{/,
  `try {`
);

// Fix match_type_id assignment
t = t.replace(
  /INSERT INTO matches \([\s\S]*?\) VALUES \(\?, \?, \?, \?, \?, \?, \?, \?, \?, \?\)/,
  `INSERT INTO matches (
        match_type_id, season_id, league_id, player1_id, proposed_datetime,
        sets_to_win, points_per_set, is_ranking, duration_hours, max_players
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

t = t.replace(
  /isRanking \? 3 : 1, seasonId, leagueId, user\.id, proposed_datetime/,
  `isRanking ? 3 : (isPoints ? 4 : 1), seasonId, leagueId, user.id, proposed_datetime`
);

// Fix isRanking assignment - add isPoints
t = t.replace(
  /const isRanking = is_ranking \? 1 : 0;/,
  `const isRanking = is_ranking ? 1 : 0;
    const isPoints = match_type === 'points';`
);

// Fix seasonId for points matches
t = t.replace(
  /const seasonId = isRanking && season \? season\.id : null;/,
  `const seasonId = (isRanking || isPoints) && season ? season.id : null;`
);

// Fix leagueId for points matches
t = t.replace(
  /const leagueId = isRanking && season \? season\.league_id : null;/,
  `const leagueId = (isRanking || isPoints) && season ? season.league_id : null;`
);

// Fix is_ranking for points matches - should be 1 so they can join
t = t.replace(
  /isRanking, duration, maxP\);/,
  `isRanking || isPoints, duration, maxP);`
);

fs.writeFileSync('server.js', t);
console.log('Server updated for points match type');
