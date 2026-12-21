const form = document.querySelector('#check-form');
const result = document.querySelector('#result');
const report = document.querySelector('#report');
const errorBox = document.querySelector('#error');
const working = document.querySelector('#working');
const sampleBadge = document.querySelector('#sample-badge');

const sample = {
  input: { companyName: 'Northstar Studio', websiteUrl: 'https://northstar.example/', description: 'Independent product design studio' },
  checkedUrl: 'https://northstar.example/',
  summary: { pass: 9, warn: 0, fail: 0 },
  signals: {
    homepage: { title: 'Northstar Studio | Product Design', metaDescription: 'Northstar is an independent product design studio.', ogSiteName: 'Northstar Studio', firstH1: 'Useful products, carefully made.', organizations: [{ type: 'Organization', name: 'Northstar Studio', url: 'https://northstar.example/', sameAs: ['https://www.linkedin.com/company/northstar-studio'] }], plainText: 'Northstar Studio creates useful digital products.' },
    about: { url: 'https://northstar.example/about', status: 'found', signals: { title: 'About Northstar Studio', firstH1: 'A small studio with a broad view', plainText: 'Northstar Studio is an independent product design team.' } },
    llms: { url: 'https://northstar.example/llms.txt', status: 'found', signals: { firstHeadingLine: '# Northstar Studio', text: '# Northstar Studio\nIndependent product design studio.' } },
    robots: { url: 'https://northstar.example/robots.txt', status: 'found', aiCrawlers: [
      { name: 'GPTBot', allowed: true, matchedRule: 'Allow: /' }, { name: 'OAI-SearchBot', allowed: true, matchedRule: 'Allow: /' },
      { name: 'ClaudeBot', allowed: true, matchedRule: 'Allow: /' }, { name: 'PerplexityBot', allowed: true, matchedRule: 'Allow: /' },
      { name: 'Google-Extended', allowed: true, matchedRule: 'Allow: /' }
    ] }
  },
  rules: [
    ['C1','Company name in page title','pass','The homepage title contains the company name.',['Title: Northstar Studio | Product Design']],
    ['C2','Canonical company name','pass','A canonical name exactly matches the company name.',['Name: Northstar Studio']],
    ['C3','Organization URL matches website','pass','Every Organization URL hostname matches the input website.',['https://northstar.example/ -> matches']],
    ['C4','Organization structured data','pass','1 Organization schema item(s) found.',['@type: Organization']],
    ['C5','Organization social profiles','pass','1 sameAs URL(s) found.',['https://www.linkedin.com/company/northstar-studio']],
    ['C6','About page identity','pass','The About page contains the company name.',['About URL: https://northstar.example/about','About title: About Northstar Studio']],
    ['C7','Description keyword alignment','pass','Description keywords found: independent, product, design, studio.',['Description: Independent product design studio','Matched words: independent, product, design, studio']],
    ['C8','llms.txt identity','pass','llms.txt mentions the company name or input domain.',['First heading: # Northstar Studio']],
    ['C9','AI crawler access','pass','5 of 5 checked AI crawlers are allowed at /.',['GPTBot: allowed (Allow: /)','OAI-SearchBot: allowed (Allow: /)','ClaudeBot: allowed (Allow: /)','PerplexityBot: allowed (Allow: /)','Google-Extended: allowed (Allow: /)']]
  ].map(([id,label,status,summary,evidence]) => ({ id,label,status,summary,evidence }))
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function signalCard(title, lines) {
  const card = element('article', 'signal');
  card.append(element('h4', '', title));
  const list = element('ul');
  lines.forEach((line) => list.append(element('li', '', line)));
  card.append(list);
  return card;
}

function render(data, isSample = false) {
  result.hidden = false; errorBox.hidden = true; report.hidden = false; sampleBadge.hidden = !isSample;
  document.querySelector('#result-title').textContent = `${data.input.companyName} signal check`;
  const summary = document.querySelector('#summary'); summary.replaceChildren();
  [['Pass',data.summary.pass],['Warn',data.summary.warn],['Fail',data.summary.fail]].forEach(([label,count]) => {
    const item = element('div'); item.append(element('strong', label.toLowerCase(), String(count)), element('span','',label)); summary.append(item);
  });
  const s = data.signals; const signals = document.querySelector('#signals'); signals.replaceChildren();
  signals.append(
    signalCard('Homepage metadata', [`Title: ${s.homepage.title || '(missing)'}`, `Meta description: ${s.homepage.metaDescription || '(missing)'}`, `og:site_name: ${s.homepage.ogSiteName || '(missing)'}`, `H1: ${s.homepage.firstH1 || '(missing)'}`]),
    signalCard('Organization JSON-LD', s.homepage.organizations.length ? s.homepage.organizations.flatMap((org) => [`Type: ${org.type}`, `Name: ${org.name || '(missing)'}`, `URL: ${org.url || '(missing)'}`, `sameAs: ${org.sameAs.join(', ') || '(missing)'}`]) : ['No Organization schema found']),
    signalCard('About page', [`Status: ${s.about.status}`, `URL: ${s.about.url || '(not found)'}`, `Title: ${s.about.signals?.title || '(missing)'}`, `H1: ${s.about.signals?.firstH1 || '(missing)'}`]),
    signalCard('llms.txt', [`Status: ${s.llms.status}`, `URL: ${s.llms.url}`, `First heading: ${s.llms.signals?.firstHeadingLine || '(missing)'}`]),
    signalCard('robots.txt AI crawlers', [`Status: ${s.robots.status}`, ...s.robots.aiCrawlers.map((bot) => `${bot.name}: ${bot.allowed ? 'allowed' : 'disallowed'} (${bot.matchedRule})`)])
  );
  const rules = document.querySelector('#rules'); rules.replaceChildren();
  data.rules.forEach((rule) => {
    const card = element('article', 'rule');
    const identity = element('div'); identity.append(element('div','rule-id',rule.id), element('span',`badge ${rule.status}`,rule.status));
    const detail = element('div'); detail.append(element('h4','',rule.label), element('p','',rule.summary), element('div','evidence',rule.evidence.join('\n')));
    card.append(identity, detail); rules.append(card);
  });
  result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showError(message) {
  result.hidden = false; report.hidden = true; sampleBadge.hidden = true; errorBox.hidden = false; errorBox.textContent = message;
  result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]'); button.disabled = true; working.textContent = 'Checking site...';
  const body = Object.fromEntries(new FormData(form).entries());
  if (!body.description) delete body.description;
  try {
    const response = await fetch('/api/check', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed with HTTP ${response.status}`);
    render(data);
  } catch (error) { showError(error instanceof Error ? error.message : 'The check could not be completed.'); }
  finally { button.disabled = false; working.textContent = ''; }
});

document.querySelector('#example-button').addEventListener('click', () => render(sample, true));
