const fs = require('fs');
let t = fs.readFileSync('views/match-new.ejs', 'utf8');

// Add third option for "Na punkty"
t = t.replace(
  /<div class="match-type-selector">[\s\S]*?<div class="match-type-option" id="rankingOption">[\s\S]*?<\/div>[\s\S]*?<\/div>/,
  `<div class="match-type-selector">
              <div class="match-type-option">
                <input type="radio" name="match_type" id="type_friendly" value="friendly" checked onchange="updateFormVisibility()">
                <label for="type_friendly" class="match-type-label">
                  <h3>🏸 Mecz towarzyski</h3>
                  <p>Dla zabawy, bez wynikow</p>
                </label>
              </div>
              <div class="match-type-option" id="pointsOption">
                <input type="radio" name="match_type" id="type_points" value="points" onchange="updateFormVisibility()">
                <label for="type_points" class="match-type-label">
                  <h3>🎯 Na punkty</h3>
                  <p>Graj na punkty z kazdym</p>
                </label>
              </div>
              <div class="match-type-option" id="rankingOption">
                <input type="radio" name="match_type" id="type_ranking" value="ranking" onchange="updateFormVisibility()">
                <label for="type_ranking" id="rankingLabel" class="match-type-label">
                  <h3>🏆 Mecz rankingowy</h3>
                  <p>Liczy sie do ligi</p>
                </label>
              </div>
            </div>`
);

// Update JavaScript - add pointsOption
t = t.replace(
  /const typeRanking = document\.getElementById\('type_ranking'\);/,
  `const typeRanking = document.getElementById('type_ranking');
    const typePoints = document.getElementById('type_points');`
);

// Update JavaScript - add pointsOption visibility handling
t = t.replace(
  /if \(typeRanking\.checked\) \{/,
  `if (typeRanking.checked || typePoints.checked) {`
);

// Add check for pointsOption in disable section
t = t.replace(
  /if \(!userInLeague\) \{/,
  `// Disable ranking and points for users not in league
    const canCreatePoints = true; // Points mode is for everyone
    if (!userInLeague) {`
);

fs.writeFileSync('views/match-new.ejs', t);
console.log('Form updated');
