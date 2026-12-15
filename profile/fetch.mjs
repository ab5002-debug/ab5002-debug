// Reads public GitHub data via the GraphQL API and saves it to profile/data/github.json.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('fetch: no GITHUB_TOKEN set, skipping. Cards will use sample data.');
  process.exit(0);
}

const query = `
query($login: String!, $cursor: String) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

async function gql(variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data.user;
}

let cursor = null;
let first = null;
const repos = [];
do {
  const user = await gql({ login: config.username, cursor });
  if (!user) throw new Error(`User ${config.username} not found`);
  first ??= user;
  repos.push(...user.repositories.nodes);
  cursor = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
} while (cursor);

const languages = {};
// skip this profile repo: its scripts aren't project code
for (const repo of repos.filter((r) => r.name.toLowerCase() !== config.username.toLowerCase())) {
  for (const { size, node } of repo.languages.edges) {
    languages[node.name] ??= { size: 0, color: node.color };
    languages[node.name].size += size;
  }
}

const cc = first.contributionsCollection;
const data = {
  fetchedAt: new Date().toISOString(),
  login: first.login,
  commits: cc.totalCommitContributions + cc.restrictedContributionsCount,
  pullRequests: first.pullRequests.totalCount,
  issues: first.issues.totalCount,
  stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
  repos: first.repositories.totalCount,
  followers: first.followers.totalCount,
  totalContributions: cc.contributionCalendar.totalContributions,
  calendar: cc.contributionCalendar.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
  ),
  languages,
};

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2) + '\n');
console.log(
  `fetch: saved ${data.calendar.length} days, ${data.repos} repos, ${Object.keys(languages).length} languages.`,
);
