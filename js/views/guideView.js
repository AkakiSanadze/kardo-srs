/**
 * Detailed "How Kardo Works" interactive guide view (Bilingual KA / EN).
 */

import { t } from '../i18n.js';
import { escapeHtml } from '../markdown.js';

export function renderGuideView(container, ctx) {
  const { lang, actions } = ctx;
  const isKa = lang === 'ka';

  container.innerHTML = isKa ? renderGeorgianGuide(lang) : renderEnglishGuide(lang);

  container.onclick = (e) => {
    const btn = e.target.closest('[data-guide-action]');
    if (!btn) return;
    if (btn.dataset.guideAction === 'go-decks') {
      actions.navigate('decks');
    }
  };
}

function renderGeorgianGuide(lang) {
  return `
    <header class="page-header">
      <h1 class="page-title">${escapeHtml(t(lang, 'guideTitle'))}</h1>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" data-guide-action="go-decks">${escapeHtml(t(lang, 'guideStartBtn'))}</button>
      </div>
    </header>

    <section class="section-card guide-hero">
      <h2 class="section-title">🎯 მთავარი იდეა: რატომ და როგორ მუშაობს Kardo?</h2>
      <p class="guide-lead">
        Kardo აერთიანებს <strong>აქტიურ გახსენებას (Active Recall)</strong> და <strong>ინტერვალურ გამეორებას (Spaced Repetition — SM-2)</strong>.
        შენ არ გიწევს იმაზე ფიქრი, როდის რა გაიმეორო ან რამდენი დღე მიუთითო ბარათს — სისტემა <strong>ჯერ გასწავლის</strong> ახალ მასალას,
        შემდეგ <strong>გცდის ტესტით ან ჩაწერით</strong> და შენი პასუხების სიზუსტის მიხედვით <strong>თვითონ გეგმავს</strong> მომდევნო გამეორებას.
      </p>
    </section>

    <section class="section-card">
      <h2 class="section-title">1. სასწავლო ციკლის 3 ეტაპი (Teach → Quiz → Auto-Schedule)</h2>
      <div class="guide-steps">
        <div class="guide-step-card">
          <div class="guide-step-badge pill pill-new">ეტაპი 1 · 📖 გაცნობა (Teach)</div>
          <p>
            როცა ბარათი <strong>სულ ახალია</strong> (ჯერ არასდროს გინახავს), სისტემა პირდაპირ გამოცდას არ გიწყობს — ჯერ გიჩვენებს კითხვასა და სრულ განმარტებას ერთად.
            წაკითხვის შემდეგ აჭერ <strong>„გასაგებია — გამომცადე →“</strong>-ს: ბარათი გადაინაცვლებს 2–3 პოზიციით უკან და იმავე სესიაში უკვე ტესტის სახით შეგამოწმებს.
          </p>
        </div>

        <div class="guide-step-card">
          <div class="guide-step-badge pill pill-due">ეტაპი 2 · 🎯 გამოცდა (Quiz)</div>
          <p>
            გასამეორებელ (და უკვე გაცნობილ ახალ) ბარათებზე შეგიძლია აირჩიო სწავლის 3 ფორმატიდან ერთ-ერთი:
          </p>
          <ul class="md-list guide-list">
            <li><strong>🎯 ტესტი (Multiple Choice):</strong> სისტემა იმავე დასტის ბარათებიდან ავტომატურად აგენერირებს 4 სავარაუდო პასუხს (<code>1–4</code> ან <code>A–D</code>).</li>
            <li><strong>⌨️ ჩაწერა (Type-in):</strong> Cloze და მოკლე ტერმინებზე პირდაპირ კრეფ პასუხს. სისტემა პატიობს მცირე ორთოგრაფიულ შეცდომას (1–2 ასო) და ცნობს შემოკლებებს (მაგ. <code>CoT</code> ან <code>Chain-of-Thought</code>).</li>
            <li><strong>🧠 ბარათი (Flip):</strong> კლასიკური გადაბრუნება გრძელი თეორიული საკითხებისთვის (<em>„ვერ გავიხსენე“</em> / <em>„ვიცოდი“</em>).</li>
          </ul>
        </div>

        <div class="guide-step-card">
          <div class="guide-step-badge pill">ეტაპი 3 · 🤖 ავტომატური SM-2 დაგეგმვა</div>
          <p>შენი პასუხის მიხედვით ძრავი ავტომატურად ირჩევს მომდევნო ინტერვალს:</p>
          <div class="guide-table-wrap">
            <table class="guide-table">
              <thead>
                <tr>
                  <th>შენი შედეგი</th>
                  <th>სისტემის შეფასება</th>
                  <th>რას აკეთებს ძრავი?</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>❌ შეცდომა ან „არ ვიცი“</td>
                  <td><span class="pill" style="background:var(--again-bg);color:var(--again-color)">თავიდან (Again)</span></td>
                  <td>გიჩვენებს სწორ პასუხსა და ახსნას; ბარათს აბრუნებს <strong>ამავე სესიის ბოლოს</strong> (ახალ ბარათზე ჯარიმის გარეშე).</td>
                </tr>
                <tr>
                  <td>⚠️ სწორია მე-2 ცდაზე ან მცირე typo-თი</td>
                  <td><span class="pill" style="background:var(--hard-bg);color:var(--hard-color)">რთული (Hard)</span></td>
                  <td>მომდევნო გამეორებას ნიშნავს <strong>1 დღეში (ხვალ)</strong>, რათა ცოდნა მყარად განმტკიცდეს.</td>
                </tr>
                <tr>
                  <td>✅ სწორია პირველივე ცდაზე</td>
                  <td><span class="pill" style="background:var(--good-bg);color:var(--good-color)">კარგი (Good)</span></td>
                  <td>ინტერვალი იზრდება პროგრესულად: <strong>3 დღე → 6 დღე → 15 დღე → 35+ დღე</strong>.</td>
                </tr>
                <tr>
                  <td>⚡ ნასწავლ ბარათზე სწრაფი (&lt;4.5წმ) ან ზუსტი ჩაწერა</td>
                  <td><span class="pill" style="background:var(--easy-bg);color:var(--easy-color)">მარტივი (Easy)</span></td>
                  <td>ინტერვალი იზრდება დაჩქარებული ბონუსით (<strong>5 დღე → 10 დღე → ×1.3</strong>).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>

    <section class="section-card">
      <h2 class="section-title">2. სწავლის რიგითობა და ბარათების სტატუსები</h2>
      <ul class="md-list guide-list">
        <li><strong>ჯერ გასამეორებელი (Due), შემდეგ ახალი (New):</strong> სწავლის დაწყებისას სისტემა ყოველთვის ჯერ გიჩვენებს უკვე ნასწავლ ბარათებს, რომელთა გამეორების დროც დადგა, და მხოლოდ ამის შემდეგ ამატებს ახალ ბარათებს მათი შექმნის თანმიმდევრობით (<code>1 → 2 → 3</code>).</li>
        <li><strong>ახალი (New):</strong> ბარათი, რომელიც ჯერ არასდროს გაგივლია.</li>
        <li><strong>სწავლაში (Learning):</strong> ბარათი, რომელიც უკვე ნახე და მისი ინტერვალი ჯერ 21 დღეზე ნაკლებია.</li>
        <li><strong>ათვისებული (Mastered):</strong> ბარათი, რომლის გამეორების ინტერვალმა მიაღწია ან გადააჭარბა <strong>21 დღეს</strong>.</li>
        <li><strong>თავისუფალი გამეორება (Practice Mode):</strong> ნებისმიერ დროს შეგიძლია გაიარო დასტა არეული (Shuffled) თანმიმდევრობით ისე, რომ SM-2-ის თარიღები და სტატისტიკა არ შეიცვალოს.</li>
      </ul>
    </section>

    <section class="section-card">
      <h2 class="section-title">3. ბარათების შექმნა, Cloze და Bulk იმპორტი</h2>
      <ul class="md-list guide-list">
        <li><strong>კლასიკური (Basic) ბარათი:</strong> წინა მხარეს იწერება კითხვა ან კოდის ფრაგმენტი, უკანა მხარეს — პასუხი და განმარტება.</li>
        <li><strong>Cloze (გამოტოვებული სიტყვა):</strong> წინა მხარეს ჩაწერე ტერმინი ორმაგ ფიგურულ ფრჩხილებში: <code>{{Transformer::არქიტექტურა}}</code>. ბარათის ტიპი ავტომატურად გადაირთვება Cloze-ზე.</li>
        <li><strong>შენახვა + ახალი:</strong> ბევრი ბარათის სწრაფად შესაყვანად გამოიყენე ღილაკი <strong>„შენახვა + ახალი“</strong> — მოდალი ღია რჩება იმავე დასტითა და ტეგებით.</li>
        <li><strong>სურათები და კოდი:</strong> შეგიძლია პირდაპირ ჩააკოპირო სურათი (<code>Ctrl+V</code>) ან ჩასვა კოდის ბლოკი (<code>\`\`\`js ... \`\`\`</code>).</li>
        <li><strong>Bulk იმპორტი:</strong> ჩასვი ბევრი ხაზი ერთდროულად ფორმატით <code>კითხვა :: პასუხი</code>, <code>კითხვა | პასუხი</code>, Tab-ით (TSV) ან პირდაპირ <code>{{Cloze}}</code> წინადადებები.</li>
      </ul>
    </section>

    <section class="section-card">
      <h2 class="section-title">4. Telegram & Hermes Agent სინქრონიზაცია</h2>
      <p class="guide-lead">
        <strong>პროგრესის</strong> გვერდზე შენი პერსონალური <code>Sync Token</code>-ის შეყვანით ვებ-აპლიკაცია, მობილური და Telegram-ის <strong>Hermes Agent</strong> ერთ საერთო ღრუბლოვან ბაზას უკავშირდება:
      </p>
      <ul class="md-list guide-list">
        <li><strong>ავტომატური შეხსენებები Telegram-ში:</strong> ჰერმესი გიგზავნის დღეს გასამეორებელ და ახალ ბარათებს პირდაპირ <code>A / B / C / D</code> სავარაუდო პასუხებით.</li>
        <li><strong>სწავლა პირდაპირ ჩატში:</strong> შეგიძლია უპასუხო მხოლოდ ასოთი (<code>A</code>, <code>B</code>, <code>C</code>, <code>D</code>) ან შენი სიტყვებით — ჰერმესი თვითონ შეაფასებს პასუხს, განაახლებს SM-2 გრაფიკს და გამოგიგზავნის შემდეგ ბარათს.</li>
        <li><strong>ბარათების გენერაცია ჩატიდან:</strong> მისწერე ჰერმესს <em>„დამიმატე 15 ბარათი Docker-ის ბრძანებებზე“</em> და ბარათები ავტომატურად გაჩნდება ვებ-აპლიკაციაშიც.</li>
      </ul>
    </section>

    <section class="section-card">
      <h2 class="section-title">5. კლავიატურის სწრაფი ღილაკები (Shortcuts)</h2>
      <div class="guide-shortcuts-grid">
        <div class="shortcut-item"><kbd>1</kbd>–<kbd>4</kbd> ან <kbd>A</kbd>–<kbd>D</kbd> <span>ტესტის ვარიანტის არჩევა</span></div>
        <div class="shortcut-item"><kbd>Space</kbd> / <kbd>Enter</kbd> <span>გასაგებია / შემდეგი ბარათი</span></div>
        <div class="shortcut-item"><kbd>Space</kbd> (ტესტისას) <span>არ ვიცი / პასუხის ნახვა</span></div>
        <div class="shortcut-item"><kbd>E</kbd> <span>მიმდინარე ბარათის რედაქტირება</span></div>
        <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>Z</kbd> <span>ბოლო სვლის გაუქმება (Undo)</span></div>
        <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> <span>ბარათის შენახვა ფორმაში</span></div>
      </div>
    </section>
  `;
}

function renderEnglishGuide(lang) {
  return `
    <header class="page-header">
      <h1 class="page-title">${escapeHtml(t(lang, 'guideTitle'))}</h1>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" data-guide-action="go-decks">${escapeHtml(t(lang, 'guideStartBtn'))}</button>
      </div>
    </header>

    <section class="section-card guide-hero">
      <h2 class="section-title">🎯 Core Idea: How Kardo Works</h2>
      <p class="guide-lead">
        Kardo combines <strong>Active Recall</strong> with <strong>Spaced Repetition (SM-2)</strong>.
        You never have to guess which interval button or day count to pick — the engine <strong>teaches</strong> new material first,
        <strong>quizzes</strong> you via Multiple Choice or Typed input, and <strong>automatically schedules</strong> your next review based on your performance.
      </p>
    </section>

    <section class="section-card">
      <h2 class="section-title">1. The 3-Stage Learning Cycle (Teach → Quiz → Auto-Schedule)</h2>
      <div class="guide-steps">
        <div class="guide-step-card">
          <div class="guide-step-badge pill pill-new">Stage 1 · 📖 Teach (First Exposure)</div>
          <p>
            When a card is <strong>brand new</strong>, Kardo shows the question and full explanation together first so you can understand it.
            Clicking <strong>"Got it — Quiz me →"</strong> moves the card 2–3 positions back in the session queue so you immediately practice retrieving it.
          </p>
        </div>

        <div class="guide-step-card">
          <div class="guide-step-badge pill pill-due">Stage 2 · 🎯 Quiz (Active Recall)</div>
          <p>When a card is ready for testing, you can use three quiz formats:</p>
          <ul class="md-list guide-list">
            <li><strong>🎯 Quiz (Multiple Choice):</strong> Automatically generates 4 options (<code>1–4</code> or <code>A–D</code>) using smart distractors from the same deck and tags.</li>
            <li><strong>⌨️ Type:</strong> Type the exact missing Cloze term or short answer (tolerates minor 1–2 letter typos and parenthetical abbreviations like <code>CoT</code>).</li>
            <li><strong>🧠 Flip:</strong> Classic flashcard flip for long conceptual questions (<em>"Missed it"</em> / <em>"Knew it"</em>).</li>
          </ul>
        </div>

        <div class="guide-step-card">
          <div class="guide-step-badge pill">Stage 3 · 🤖 Automatic SM-2 Scheduling</div>
          <p>Based on your response, the engine schedules the card automatically:</p>
          <div class="guide-table-wrap">
            <table class="guide-table">
              <thead>
                <tr>
                  <th>Your Outcome</th>
                  <th>Auto-Grade</th>
                  <th>What the Engine Does</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>❌ Incorrect or "I don't know"</td>
                  <td><span class="pill" style="background:var(--again-bg);color:var(--again-color)">Again</span></td>
                  <td>Reveals the correct answer & explanation; re-queues the card at the <strong>end of the current session</strong> (zero penalty on brand-new cards).</td>
                </tr>
                <tr>
                  <td>⚠️ Correct on 2nd try or with minor typo</td>
                  <td><span class="pill" style="background:var(--hard-bg);color:var(--hard-color)">Hard</span></td>
                  <td>Schedules the next review in <strong>1 day (tomorrow)</strong> to reinforce recall.</td>
                </tr>
                <tr>
                  <td>✅ Correct on first try</td>
                  <td><span class="pill" style="background:var(--good-bg);color:var(--good-color)">Good</span></td>
                  <td>Expands the interval progressively: <strong>3d → 6d → 15d → 35d+</strong>.</td>
                </tr>
                <tr>
                  <td>⚡ Fast (&lt;4.5s) or exact typed recall on studied card</td>
                  <td><span class="pill" style="background:var(--easy-bg);color:var(--easy-color)">Easy</span></td>
                  <td>Applies an accelerated interval bonus (<strong>5d → 10d → ×1.3</strong>).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>

    <section class="section-card">
      <h2 class="section-title">2. Queue Ordering & Card Maturity</h2>
      <ul class="md-list guide-list">
        <li><strong>Review Due First, New Cards Second:</strong> Sessions always prioritize previously studied cards whose due date has arrived, followed by new cards in chronological creation order (<code>1 → 2 → 3</code>).</li>
        <li><strong>New:</strong> Cards that have not been studied yet.</li>
        <li><strong>Learning:</strong> Studied cards with an interval under 21 days.</li>
        <li><strong>Mastered:</strong> Cards whose review interval has reached <strong>21+ days</strong>.</li>
        <li><strong>Practice Mode:</strong> Shuffles cards for free practice at any time without altering SM-2 due dates or review logs.</li>
      </ul>
    </section>

    <section class="section-card">
      <h2 class="section-title">3. Telegram & Hermes Agent Sync</h2>
      <p class="guide-lead">
        Connect your personal <code>Sync Token</code> in the <strong>Progress</strong> tab to sync your decks, cards, and reviews across desktop, mobile, and your <strong>Hermes Telegram Agent</strong>:
      </p>
      <ul class="md-list guide-list">
        <li><strong>Interactive Reminders:</strong> Telegram reminders include the next due question and <code>A / B / C / D</code> options right in the notification.</li>
        <li><strong>1-Step Chat Study:</strong> Reply with <code>A/B/C/D</code> or in your own words — Hermes grades your answer, updates SM-2 automatically, and sends the next card.</li>
      </ul>
    </section>

    <section class="section-card">
      <h2 class="section-title">4. Keyboard Shortcuts</h2>
      <div class="guide-shortcuts-grid">
        <div class="shortcut-item"><kbd>1</kbd>–<kbd>4</kbd> or <kbd>A</kbd>–<kbd>D</kbd> <span>Select quiz option</span></div>
        <div class="shortcut-item"><kbd>Space</kbd> / <kbd>Enter</kbd> <span>Confirm Teach / Next Card</span></div>
        <div class="shortcut-item"><kbd>Space</kbd> (during Quiz) <span>I don't know / Show answer</span></div>
        <div class="shortcut-item"><kbd>E</kbd> <span>Quick Edit active card</span></div>
        <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>Z</kbd> <span>Undo last action</span></div>
        <div class="shortcut-item"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> <span>Save card in modal</span></div>
      </div>
    </section>
  `;
}
