/** The fictional Brightloaf handbook. Two steps are missing on purpose. */
export interface SamplePage { key: string; title: string; body: string }

const ol = (...items: string[]) => `<ol>${items.map((i) => `<li><p>${i}</p></li>`).join('')}</ol>`;
const p = (text: string) => `<p>${text}</p>`;

export const SAMPLE_ROLE = 'backend developer';
export const SAMPLE_STARTER = [
  'A work laptop with git, Node.js and a code editor installed',
  'A company email address and password',
  'Access to the team chat, including every channel a page mentions',
  'Access to the Brightloaf GitHub organisation',
  'General programming knowledge: git, npm, SQL, pull requests',
];

export const SAMPLE_ROOT = 'Brightloaf handbook: your first week';
export const SAMPLE_PAGES: SamplePage[] = [
  {
    key: 'root', title: SAMPLE_ROOT,
    body: p('Welcome to Brightloaf! We make the app that bakeries use to take cake and bread orders.') +
      p('By the end of your first week you should have done three things:') +
      ol('Get the orders service running on your laptop.', 'Connect to the test database and look up an order.', 'Release a small change to staging.') +
      p('Each one has its own page in this handbook. Have fun, and ask if you get stuck.'),
  },
  {
    key: 'setup', title: 'Run the orders service',
    body: p('The orders service is the heart of Brightloaf. It takes about ten minutes to get it running.') +
      ol('Clone the <code>brightloaf/orders</code> repository from GitHub.', 'Run <code>npm install</code> in the repository folder.',
        'Copy <code>.env.example</code> to <code>.env</code>. The defaults work on every laptop.',
        'Run <code>npm start</code> and open <code>http://localhost:4000/health</code>. You should see the word &ldquo;ok&rdquo;.'),
  },
  {
    key: 'database', title: 'Connect to the test database',
    body: p('The test database holds fake orders. You can read anything in it, and you cannot break it.') +
      ol('Install the TablePlus app from <code>tableplus.com</code>.',
        'Create a new PostgreSQL connection to <code>testdb.brightloaf.example</code>, port 5432, database name <code>orders_test</code>.',
        'Log in with your database account.',
        'Run <code>select * from orders limit 5;</code> to look up some orders.'),
  },
  {
    key: 'release', title: 'Release a change to staging',
    body: p('Staging is our practice copy of the live app. Releasing there is safe, so do it often.') +
      ol('Create a branch in the <code>brightloaf/orders</code> repository and make your change. For a first release, any small change will do, such as fixing a typo in the README.', 'Open a pull request.',
        'Ask someone in the <code>#orders-reviews</code> channel to review it. Anyone on the team can approve.',
        'Merge the pull request.',
        'Start the release with the deploy key.',
        'Open <code>https://staging.brightloaf.example</code> and check that your change is there.'),
  },
  {
    key: 'people', title: 'Who is who at Brightloaf',
    body: p('Nadia leads the engineering team. Karim looks after our data and databases. Lena runs customer support. Tomas designs the app.') +
      p('Say hello in <code>#welcome</code> on your first day.'),
  },
  {
    key: 'holiday', title: 'Holidays and time off',
    body: p('You have 25 days of holiday a year. Ask Nadia at least two weeks before you want to be away, then add it to the team calendar.'),
  },
];

/** What a teammate would answer. Used by the test harness and the recorded run. */
export const SAMPLE_ANSWERS: Record<string, string> = {
  'Connect to the test database': 'Ah, you have to request it in #data-access. I approve them, usually the same day, and the bot sends you a username and password.',
  'Release a change to staging': 'The deploy key is in the shared password manager at vault.brightloaf.example, under "Staging". You sign in with your company email. Then run `npm run release` and paste the key when it asks.',
};
