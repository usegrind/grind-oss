// Your CV content: facts and the bullet library. Onboarding fills this from your own documents, one confirmed fact
// at a time; every fact here must also be in profile/facts.md. Nothing below is real: replace every [bracket].
// Bullets may use {{company}} and {{role}}, filled in when a CV is built for one application.

export const person = {
  name: '[Your name]',
  location: '[City, Country]',
  phone: '[Phone]',
  email: '[you@example.com]',
  links: [{ label: '[Portfolio]', url: 'https://example.com' }],
};

export const bullets = {
  'job1.main': '[What you did, for whom, and the result, with a number if there is one.]',
  'job1.second': '[A second piece of work at this employer.]',
  'job2.main': '[What you did at your previous employer.]',
};

export const experience = [
  { id: 'job1', company: '[Current or last employer]', url: '', location: '[City]', dates: '[Year] to now', note: '', roles: [{ id: 'job1', title: '[Your title there]', dates: '[Year] to now' }] },
  { id: 'job2', company: '[Previous employer]', url: '', location: '[City]', dates: '[Year] to [Year]', note: '', roles: [{ id: 'job2', title: '[Your title there]', dates: '[Year] to [Year]' }] },
];

export const projects = {};

export const recognition = [];

export const education = [{ title: '[Qualification]', text: '[School]', meta: '[Year]' }];
