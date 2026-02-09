// Dodanie formularza wyników par do match-detail.ejs
const fs = require('fs');

const filePath = 'views/match-detail.ejs';
let content = fs.readFileSync(filePath, 'utf8');

// Kod do dodania - sekcja wyników par
const pairResultsSection = `

          <!-- Na punkty match - show results for each pair -->
          <% if (match.match_type_id === 4) { %>
            <div style="margin-top: 30px; padding: 20px; background: #f8f9fa; border-radius: 10px;">
              <h4 style="margin-bottom: 15px; color: #555;">Wyniki meczów - każdy z każdym</h4>

              <% 
                const players = [];
                if (match.player1_id) players.push({ id: match.player1_id, name: match.p1_nickname || match.p1_name + ' ' + match.p1_surname });
                if (match.player2_id) players.push({ id: match.player2_id, name: match.p2_nickname || match.p2_name + ' ' + match.p2_surname });
                if (match.player3_id) players.push({ id: match.player3_id, name: match.p3_nickname || match.p3_name + ' ' + match.p3_surname });
                if (match.player4_id) players.push({ id: match.player4_id, name: match.p4_nickname || match.p4_name + ' ' + match.p4_surname });
              %>

              <% for (let i = 0; i < players.length; i++) { %>
                <% for (let j = i + 1; j < players.length; j++) { %>
                  <% 
                    const pA = players[i];
                    const pB = players[j];
                    const pairResult = pairResults && pairResults.find(r => 
                      (r.player_a_id === pA.id && r.player_b_id === pB.id) ||
                      (r.player_a_id === pB.id && r.player_b_id === pA.id)
                    );
                    const isPlayerA = user.id === pA.id;
                    const isPlayerB = user.id === pB.id;
                    const canEdit = isPlayerA || isPlayerB;
                    
                    // Determine which sets to show based on current user
                    let pSets = null, oppSets = null, opponentName = '';
                    if (pairResult) {
                      if (pairResult.player_a_id === pA.id) {
                        pSets = pairResult.player_a_sets;
                        oppSets = pairResult.player_b_sets;
                      } else {
                        pSets = pairResult.player_b_sets;
                        oppSets = pairResult.player_a_sets;
                      }
                    }
                    opponentName = isPlayerA ? pB.name : pA.name;
                  %>
                  
                  <div style="margin-bottom: 20px; padding: 15px; background: #fff; border-radius: 8px; border: 1px solid #e0e0e0;">
                    <div style="font-weight: 600; margin-bottom: 10px; color: #333;">
                      <%= pA.name %> vs <%= pB.name %>
                    </div>
                    
                    <% if (canEdit) { %>
                      <form action="/matches/<%= match.id %>/pair-result" method="POST" style="display: flex; gap: 15px; align-items: center;">
                        <input type="hidden" name="player_a_id" value="<%= pA.id %>">
                        <input type="hidden" name="player_b_id" value="<%= pB.id %>">
                        
                        <div style="flex: 1;">
                          <label style="font-size: 12px; color: #666;">Twoje sety:</label>
                          <input type="number" name="<%= isPlayerA ? 'player_a_sets' : 'player_b_sets' %>" 
                            value="<%= pSets !== null ? pSets : '' %>" min="0" max="99" placeholder="0"
                            style="width: 60px; padding: 8px; border: 2px solid #e0e0e0; border-radius: 6px;">
                        </div>
                        
                        <div style="font-weight: bold; color: #666;">vs</div>
                        
                        <div style="flex: 1;">
                          <label style="font-size: 12px; color: #666;">Sety <%= opponentName %>:</label>
                          <input type="number" name="<%= isPlayerA ? 'player_b_sets' : 'player_a_sets' %>" 
                            value="<%= oppSets !== null ? oppSets : '' %>" min="0" max="99" placeholder="0"
                            style="width: 60px; padding: 8px; border: 2px solid #e0e0e0; border-radius: 6px;">
                        </div>
                        
                        <button type="submit" class="primary" style="padding: 8px 15px; font-size: 14px; background: #28a745;">
                          Zapisz
                        </button>
                      </form>
                    <% } else { %>
                      <div style="display: flex; gap: 15px; align-items: center; color: #666;">
                        <span><%= pA.name %>: <strong><%= pairResult && pairResult.player_a_sets !== null ? pairResult.player_a_sets : '-' %></strong></span>
                        <span style="font-weight: bold;">vs</span>
                        <span><%= pB.name %>: <strong><%= pairResult && pairResult.player_b_sets !== null ? pairResult.player_b_sets : '-' %></strong></span>
                      </div>
                    <% } %>
                  </div>
                <% } %>
              <% } %>
            </div>
          <% } %>
`;

// Szukamy "</div>" po sekcji "Zarządzaj uczestnikami"
const marker = '          <% } else if (match.match_type_id === 4) { %>';
if (content.includes(marker)) {
  // Sprawdź czy sekcja już istnieje
  if (!content.includes('Wyniki meczów - każdy z każdym')) {
    content = content.replace(marker, marker + pairResultsSection);
    fs.writeFileSync(filePath, content);
    console.log('Dodano sekcję wyników par do match-detail.ejs');
  } else {
    console.log('Sekcja wyników par już istnieje');
  }
} else {
  console.log('Nie znaleziono markera do wstawienia');
  // Spróbuj innego podejścia - dodaj na końcu pliku przed </div> dashboard-section
  console.log('Próbuję alternatywnego podejścia...');
  
  // Znajdź "</div>" na końcu pliku (zamykanie dashboard-section)
  const altMarker = '      </div>\n    </main>\n  </div>';
  if (content.includes(altMarker)) {
    if (!content.includes('Wyniki meczów - każdy z każdym')) {
      content = content.replace(altMarker, pairResultsSection + '\n' + altMarker);
      fs.writeFileSync(filePath, content);
      console.log('Dodano sekcję wyników par (alt) do match-detail.ejs');
    } else {
      console.log('Sekcja wyników par już istnieje');
    }
  } else {
    console.log('Nie znaleziono alternatywnego miejsca');
  }
}
