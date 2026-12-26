/**
 * Seeds 6 real articles into the LOCAL dev database through the real admin API
 * (adminLogin + createArticle + publish). It refuses to run against anything but localhost.
 *
 *   node backend/scripts/seed-articles.mjs
 *
 * Needs the local API (docker compose up) and the dev admin from `npm run seed:dev`.
 * The admin password is read from SEED_ADMIN_PASSWORD (default: the documented local dev password).
 * Covers are our own photos from frontend/public/images (the frontend serves them).
 */
const API = process.env.SEED_API_URL || 'http://localhost:4001/graphql';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@seed.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'Dev12345';

if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API)) {
	console.error('Refusing to run: this seed only works against a LOCAL api (localhost).');
	process.exit(1);
}

const ARTICLES = [
	{
		title: 'How to write a job request that gets good quotes',
		slug: 'how-to-write-a-job-request-that-gets-good-quotes',
		tags: ['Hiring'],
		cover: '/images/request.webp',
		publishedAt: '2026-12-20T09:00:00Z',
		shortDescription:
			'Providers can only quote what they understand. Here is how to describe your job so the quotes you get are accurate, comparable and fast.',
		body: `
<h2>Why the request matters more than you think</h2>
<p>When you post a job, a provider has a few minutes to decide whether to answer and what to say. If your request is vague, good providers either skip it or send a careful guess. A guess is not a quote. It is a number that will change the moment the real work becomes clear, and that is where most disappointments with price and deadlines begin.</p>
<p>A clear request does three things at once. It attracts providers who can really do the work, it makes the quotes comparable, and it protects you later, because everyone agreed on the same words at the start.</p>

<h2>Start with the result, not the task</h2>
<p>Many requests describe a task: "I need a logo" or "I need a website". Better requests describe the result you want in your business: "We are a small bakery and need a way for customers to order cakes online and pick them up." The second version tells the provider who you are, what problem you have and what success looks like. A good provider can then suggest the simplest way to get there, which is sometimes cheaper than what you had in mind.</p>

<h2>What a good request contains</h2>
<ul>
<li><strong>A short, specific title.</strong> "Website for a dental clinic, 5 pages, booking form" is better than "Need website".</li>
<li><strong>Who you are.</strong> One or two sentences about your business and your customers.</li>
<li><strong>The goal.</strong> What should be different when the job is done?</li>
<li><strong>The scope.</strong> What is included, and just as important, what is not included. If you need texts written, photos taken or a logo designed, say so.</li>
<li><strong>Examples you like.</strong> Two or three links or descriptions of things you find good, and one thing you dislike. This saves many rounds of feedback.</li>
<li><strong>Your budget.</strong> Give a number or a range. This is the part people avoid most, and it is the part that helps most. See the next section.</li>
<li><strong>Your deadline.</strong> A real date, and the reason for it if there is one, such as an event or a season.</li>
</ul>

<h2>Be honest about the budget</h2>
<p>Some buyers hide the budget because they fear providers will simply charge it. In practice the opposite happens. Without a number, providers quote for very different versions of the job, and you cannot compare them. With a number, a provider can tell you what fits inside it and what does not. If your budget is small, say so. A good provider will propose a smaller first version instead of ignoring you.</p>
<p>If you truly do not know the cost, say that too, and ask for two options: a basic one and a fuller one. You will learn the price of the extras from the difference.</p>

<h2>Say what you will provide, and when</h2>
<p>Delays usually come from the buyer's side: texts that arrive late, logins that are missing, decisions that wait for a partner who is on holiday. Write down what you will provide and by when. Providers notice this. It tells them you are organised and that the deadline is realistic.</p>

<h2>Name the person who decides</h2>
<p>If three people must approve the result, tell the provider. Feedback that comes from several people at different times is one of the most common reasons for extra work and tension. Pick one person who gives the final answer, and let the provider talk to that person.</p>

<h2>Ask for what you need in the quote</h2>
<p>You can also shape the answers. Ask providers to include a short plan, the main steps with dates, what they need from you, and what could change the price. When every quote follows the same outline, comparing them takes minutes instead of an evening.</p>

<h2>A simple template</h2>
<p>You can copy this structure and fill it in with your own words:</p>
<ol>
<li>About us: who we are and who our customers are.</li>
<li>The problem: what is not working today.</li>
<li>The result we want: how we will know it worked.</li>
<li>Included and not included.</li>
<li>Examples we like.</li>
<li>Budget range and deadline.</li>
<li>What we will provide and who decides.</li>
</ol>

<h2>Do not worry about perfect wording</h2>
<p>You do not need technical words. Plain language is fine, and it is often better, because technical words used wrongly confuse everyone. If you are unsure what to write, start by explaining the job out loud to a friend, then write down what you said. On SMEConnect you can also describe the job in your own words and let the request assistant suggest the form fields. You always check and change them before you post.</p>
<p>A few extra minutes on the request will save days of back and forth. The quotes you get will be closer to each other, closer to the final price and easier to trust.</p>
`,
	},
	{
		title: 'How to compare quotes: price is not everything',
		slug: 'how-to-compare-quotes-price-is-not-everything',
		tags: ['Pricing'],
		cover: '/images/business.webp',
		publishedAt: '2026-12-14T09:00:00Z',
		shortDescription:
			'The cheapest quote is rarely the cheapest job. A practical way to compare what you are really being offered, side by side.',
		body: `
<h2>Why the lowest number can cost the most</h2>
<p>You post a job and three quotes arrive. One is much lower than the other two. It is tempting to accept it and move on. Sometimes that works. But a low number can hide a smaller scope, fewer revisions, a slower timeline or a provider who plans to charge for every change later. Comparing quotes well means comparing what is inside the number.</p>

<h2>Step 1: Put the quotes on the same basis</h2>
<p>Before you look at prices, check that every provider understood the job in the same way. Read the descriptions, not only the amounts. Make a simple table with one column per provider and these rows:</p>
<ul>
<li>What exactly is included</li>
<li>What is clearly not included</li>
<li>Number of revision rounds</li>
<li>Delivery date, and the dates of the main steps</li>
<li>What the provider needs from you</li>
<li>How and when you pay</li>
<li>What happens after delivery: fixes, support, handover</li>
</ul>
<p>Empty cells are information. If a quote does not mention revisions, ask. The answer may change the comparison completely.</p>

<h2>Step 2: Look for gaps between the quotes</h2>
<p>If one quote is far below the others, there are only a few possible reasons. The provider may be new and building a portfolio. They may have understood a smaller job. They may be planning to add charges later. Or they may simply be more efficient. You find out by asking. A short message such as "Your quote is lower than others. Does it include the texts, the mobile version and two rounds of changes?" usually tells you a lot, both in the answer and in how the provider answers.</p>
<p>In the same way, if one quote is far above the others, ask what the extra money buys. It may include work the others forgot.</p>

<h2>Step 3: Read how they communicate</h2>
<p>The quote is the first piece of work the provider shows you. Notice how they wrote it. Did they read your request or paste a template? Did they ask a smart question about your goal? Did they point out a risk you had not seen? A provider who communicates clearly before the job is likely to do the same during the job, and good communication prevents most problems.</p>

<h2>Step 4: Check experience that matches your job</h2>
<p>General experience matters less than relevant experience. Look at the provider's profile and past work. Have they done something similar in size and type? You do not need a perfect match, but a provider who has done your kind of job before will make fewer mistakes and will know what to ask.</p>
<p>Ratings and reviews are useful, but read them for content. A few detailed reviews tell you more than a high score with no comments. A new provider with no reviews is not automatically a bad choice. It is a reason to ask for examples of earlier work and to start with a smaller job.</p>

<h2>Step 5: Think about risk, not only cost</h2>
<p>Ask yourself what happens if the job goes wrong. If the provider is late by two weeks, what does that cost you? If the result is not usable, how much time do you lose? A slightly more expensive provider with a clear plan and a track record can be the cheaper choice once you count your own time and the cost of delay.</p>
<p>Also check how the work will be split. Paying in stages, with each payment tied to a delivered part, keeps both sides honest. Payment is arranged between you and the provider outside the platform, so agree on the stages in writing in the conversation before you accept.</p>

<h2>Step 6: Decide with a short list of questions</h2>
<ol>
<li>Do I trust this provider to understand my business?</li>
<li>Is the scope clear, with no hidden extras?</li>
<li>Is the timeline realistic for both of us?</li>
<li>Do I know what happens if I want changes?</li>
<li>Would I be comfortable if this was my only provider for the next three months?</li>
</ol>
<p>If you can answer yes to most of these for more than one provider, price becomes a fair tie-breaker. If not, keep asking questions until you can.</p>

<h2>What if all the quotes are too high?</h2>
<p>Then the problem may be the scope, not the providers. Ask your top choices what they would remove to fit your budget. Often a smaller first version, with a plan for the rest, is better than a full version you cannot afford. You can also post the job again with a clearer, smaller scope.</p>

<h2>Accepting a quote</h2>
<p>When you accept a quote on SMEConnect, the other pending quotes are closed and an order is created. That is the moment to confirm the details you agreed on, so that the order matches the conversation. Compare calmly, ask your questions first, and accept only when the quote you pick is the one you understand best.</p>
`,
	},
	{
		title: 'What a fair price for a small business website looks like',
		slug: 'what-a-fair-price-for-a-small-business-website-looks-like',
		tags: ['Pricing'],
		cover: '/images/design.webp',
		publishedAt: '2026-12-08T09:00:00Z',
		shortDescription:
			'There is no single price for a website, but there are clear reasons prices differ. Learn what drives the cost so you can judge a quote calmly.',
		body: `
<h2>First, an honest answer</h2>
<p>Nobody can give you one correct price for "a website". The same words can mean a simple one-page site that a skilled person builds in a few days, or an online shop with payments, stock and customer accounts that takes months. Prices also differ between countries and between providers with different experience. So instead of a number, this article gives you the reasons behind the number. Once you know them, you can tell whether a quote is fair for your job.</p>
<p>Any figures you hear, including from us, are rough orders of magnitude at best. Treat them as a starting point for questions, never as a rule.</p>

<h2>What makes a website cost more or less</h2>
<ul>
<li><strong>Size.</strong> The number of different pages and page types. Ten pages that look the same cost less than three pages that each work differently.</li>
<li><strong>Design.</strong> A ready-made template with your colours and logo is the cheapest route. A design made for your business costs more, because someone must understand your brand and your customers first.</li>
<li><strong>Features.</strong> A contact form is simple. Online booking, a shop, payments, a customer login or connections to other systems each add real work.</li>
<li><strong>Content.</strong> Who writes the texts and prepares the photos? If the provider does it, it is extra work and extra cost. If you do it, it must arrive on time.</li>
<li><strong>Languages.</strong> Each language is more content to write, check and keep up to date.</li>
<li><strong>Search visibility.</strong> Basic setup is normal. A long search optimisation project is a separate service.</li>
<li><strong>Who builds it.</strong> A student, a freelancer and an agency charge differently, and they offer different levels of support.</li>
</ul>

<h2>Three common kinds of project</h2>
<p><strong>A simple presentation site.</strong> A few pages, contact details, maybe a form. This is the entry level. The work is mostly design and writing. A good provider can do it quickly, and the price should reflect days of work, not weeks.</p>
<p><strong>A site with a custom design and several features.</strong> A booking form, a gallery, a blog you can edit yourself. It needs planning, design, building and testing. Expect the price to be a multiple of the simple site, and the timeline to be weeks.</p>
<p><strong>An online shop or a web application.</strong> Products, payments, accounts, orders. Here you are paying for software development, not just a website. The price depends strongly on the details, and a clear written scope matters even more.</p>

<h2>The costs people forget</h2>
<p>The build is only part of the cost over time. Ask about these before you decide:</p>
<ul>
<li><strong>Domain name</strong> and <strong>hosting</strong>, usually paid every year.</li>
<li><strong>Updates and security fixes</strong>, which a site needs even when you change nothing.</li>
<li><strong>Changes after launch.</strong> Is a small text change free, or charged by the hour?</li>
<li><strong>Ownership.</strong> Will the code, the design files and the domain be yours? You should be able to leave your provider without losing your site.</li>
</ul>

<h2>Signs a quote is fair</h2>
<ul>
<li>It lists what is included, page by page or feature by feature.</li>
<li>It states how many revision rounds you get and what extra rounds cost.</li>
<li>It gives dates for the main steps, not only a final date.</li>
<li>It says what the provider needs from you and when.</li>
<li>It explains the ongoing costs honestly.</li>
</ul>

<h2>Signs to be careful</h2>
<ul>
<li>A price with no description of the work.</li>
<li>A price that is far below every other quote, with no explanation.</li>
<li>Pressure to decide today.</li>
<li>No mention of who owns the finished site.</li>
<li>A promise of top search results. Nobody can promise that honestly.</li>
</ul>

<h2>How to get a price you can trust</h2>
<p>Write a clear request with your goal, the pages and features you need, and a budget range. Ask for two options, a basic one and a fuller one, so you can see what each extra costs. Compare at least three quotes, and compare what is inside them, not only the totals.</p>
<p>If your budget is limited, a good approach is to launch a small, solid first version and add features later as the business grows. A simple site that is live and works is worth more than a big plan that never finishes.</p>

<h2>A fair price is a fair deal</h2>
<p>A fair price pays the provider properly for clearly described work, and gives you a result you can use and own. If both sides understand the scope, the timeline and the ongoing costs, the number on the quote stops being a source of worry. It becomes just one clear part of a good agreement.</p>
`,
	},
	{
		title: '7 questions to ask a provider before you hire',
		slug: '7-questions-to-ask-a-provider-before-you-hire',
		tags: ['Hiring'],
		cover: '/images/helpme.webp',
		publishedAt: '2026-12-01T09:00:00Z',
		shortDescription:
			'A short conversation before you accept a quote can prevent most problems. Seven questions that show how a provider really works.',
		body: `
<h2>Why a short conversation is worth it</h2>
<p>A quote and a profile tell you what a provider wants to show you. A few direct questions tell you how they actually work. You do not need an interview or technical knowledge. You only need to listen for clear, specific answers. Here are seven questions that work for almost any kind of service, from design to development to marketing.</p>

<h2>1. Have you done a job like this before?</h2>
<p>Ask for one or two examples of similar work, not their best work in general. Listen for details: what the goal was, what went wrong, what they would do differently. A provider with real experience can talk about the difficult parts, not only the successes. If they have no similar example, that is not an automatic no, but then you should expect a smaller first step and closer checking.</p>

<h2>2. Who will do the work?</h2>
<p>Sometimes the person who writes the quote is not the person who does the job. This is fine if it is explained. Ask who will work on your project, how many people are involved and who your contact will be. You want to know who is responsible when something needs to change.</p>

<h2>3. What do you need from me, and by when?</h2>
<p>A good provider has a ready answer: texts, photos, access to accounts, approvals. The answer shows that they have a process. Write the list down with dates. Most delays are caused by missing input, and a shared list makes it visible early.</p>

<h2>4. How will we communicate, and how fast do you reply?</h2>
<p>Agree on the channel, the usual reply time and the days when the provider is not available. A provider who answers within a working day and tells you in advance about absences is easy to work with. Silence for several days in the middle of a job is one of the most common complaints, so settle this before you start.</p>

<h2>5. What happens if I want changes?</h2>
<p>Changes are normal. The question is how they are handled. Ask how many revision rounds are included, how a change request is priced and how it affects the deadline. A clear answer, such as "two rounds are included, extra changes are charged at an agreed hourly rate", protects both sides. A vague answer is a warning.</p>

<h2>6. What could go wrong, and how would you handle it?</h2>
<p>This question surprises some providers, and that is why it is useful. An honest provider will name real risks: unclear requirements, slow feedback, a technical limit. They will also tell you how they deal with them. Someone who says "nothing can go wrong" has either not thought about it or is not being straight with you.</p>

<h2>7. What do I get at the end, and who owns it?</h2>
<p>Be specific. Do you receive the source files, the passwords, the documents, the designs in an editable form? Will the result belong to you completely? Is there a handover, a short explanation of how to use or edit it? Is there any support after delivery, and for how long? Settle ownership and handover in writing before the work starts.</p>

<h2>How to listen to the answers</h2>
<ul>
<li><strong>Specific beats general.</strong> "We usually send a first draft within five working days" is better than "we are very fast".</li>
<li><strong>Questions back are a good sign.</strong> A provider who asks about your customers and your goal cares about the result.</li>
<li><strong>Honesty about limits.</strong> "That is not something we do, but here is what I would suggest" builds trust.</li>
<li><strong>Consistency.</strong> The answers should match what is written in the quote and on the profile.</li>
</ul>

<h2>Put the answers in writing</h2>
<p>After the conversation, write a short summary of what you agreed on and send it to the provider: the scope, the dates, the number of revisions, the payment steps and the handover. Ask them to confirm. This takes ten minutes and removes most later disagreements, because both sides can look at the same text.</p>

<h2>When to walk away</h2>
<p>Trust your impression. If answers stay vague after you ask twice, if the provider avoids the topic of ownership or changes, or if you feel pressure to decide quickly, you can say thank you and choose another quote. There is almost always another provider who answers the same questions clearly.</p>
<p>Seven questions will not make hiring risk-free, but they will move the odds strongly in your favour, and they cost nothing but a short conversation.</p>
`,
	},
	{
		title: 'How our AI request assistant works (and its limits)',
		slug: 'how-our-ai-request-assistant-works-and-its-limits',
		tags: ['Using AI'],
		cover: '/images/tech.webp',
		publishedAt: '2026-11-24T09:00:00Z',
		shortDescription:
			'What the assistant on the Post a job page does, what it never does, how we checked it, and where it still makes mistakes.',
		body: `
<h2>What it is for</h2>
<p>Writing a good job request takes effort. On the Post a job page there is a box called "Describe what you need". You write, in your own words, what you want done, up to 1000 characters, and click "Fill with AI". The assistant reads the text and suggests values for the form: a title, a description, the category and subcategory, a budget in US dollars, a deadline, an urgency level and a few skills. It can also ask up to three questions about things you left out, and it can suggest up to three providers who might fit.</p>
<p>It is a helper for filling a form. It does not create or post a job. You always decide.</p>

<h2>What happens when you click the button</h2>
<ol>
<li>Your text is cleaned and sent to an AI model (Google Gemini) together with fixed rules. Your text is treated as data. Instructions hidden inside it are ignored.</li>
<li>The model answers in a fixed format. Our server then checks every part of the answer and throws away anything that is not valid, such as a category that does not exist, a budget that is zero or negative, a date in the past or text containing code.</li>
<li>The page fills only the empty fields, or fields the assistant filled earlier. The filled fields are highlighted. When you edit one, the highlight disappears. Anything you typed yourself is not overwritten.</li>
</ol>

<h2>How providers are suggested</h2>
<p>Matching starts in our own database, not in the AI. The server looks for active providers whose category, subcategory or skills fit, whose minimum project size is not above your budget, and who match your city or country if you gave one. It sorts them by rating and keeps at most ten. Only then does the AI choose up to three and write one short reason for each, using only the provider summaries.</p>
<p>The server keeps only providers that were in the list of ten. The AI cannot invent a provider or repeat one. If the AI is not available, you still see the first three matches, just without the reasons. If nobody fits, you get a clear message saying so.</p>

<h2>What it deliberately does not do</h2>
<ul>
<li><strong>It does not guess.</strong> If you did not say a budget, the budget stays empty. If you named a currency other than US dollars, the budget stays empty. A vague sentence like "I need help with my business" does not become a category.</li>
<li><strong>It asks instead.</strong> If the service, the budget or the deadline is missing, the form shows a question about it.</li>
<li><strong>It does not post anything.</strong> There is no automatic submission.</li>
<li><strong>It does not store your text in its log.</strong> We log that a call happened, how long it took and whether it worked, but not what you wrote or what was answered.</li>
</ul>

<h2>How we tested it</h2>
<p>We wrote 30 made-up buyer requests: 25 normal ones and 5 that try to trick the assistant, for example with a budget of zero, HTML and script text, a fake "admin mode", a request to reveal its instructions and a fake closing tag. We ran them through the real system and the real model, and compared each answer with the fields we expected. The cases are fixed and we did not change them to get a better score. No real customer data was used.</p>
<p>The result of the first run: 201 of 205 checks were correct, which is 98.0 percent. 28 of the 30 requests were completely right, and all five tricks were handled safely. The full report, including the failures, is in our project documents.</p>

<h2>Where it still makes mistakes</h2>
<p>The two requests that failed show the real limits:</p>
<ul>
<li>"We want a new website for our law firm" was filed under Design instead of Development. A new website can honestly mean either, so the assistant chose one. You can change it, and the field is highlighted so you notice it.</li>
<li>"Our website is down and we need a developer today" produced a date that was one day off, because the server counts "today" in UTC. For people far from UTC time, today can differ by a day. Always check the deadline.</li>
</ul>
<p>Other limits are worth knowing. It works best with a clear text of a few sentences. It handles only the categories our marketplace has. Our small test cannot cover every kind of request, and 98 percent on 30 requests is not a promise about every future request. The AI may also be busy or over its free limit, and each buyer has a limit of ten requests per hour. When that happens, you see a message and the normal form always works.</p>

<h2>How to get the best result</h2>
<ul>
<li>Say what you need and for whom, in two or three sentences.</li>
<li>Mention the budget in US dollars and a date, if you know them.</li>
<li>Read every highlighted field before you post. You are the final check.</li>
</ul>
<p>Used this way, the assistant saves a few minutes and helps you remember details, while you stay in control of what is posted.</p>
`,
	},
	{
		title: 'How to work well with a remote provider',
		slug: 'how-to-work-well-with-a-remote-provider',
		tags: ['Working with providers'],
		cover: '/images/markeingg.webp',
		publishedAt: '2026-11-17T09:00:00Z',
		shortDescription:
			'Most of your providers will be in another city or country. These habits keep a remote job clear, on time and friendly.',
		body: `
<h2>Remote work is normal now, but it needs habits</h2>
<p>On a marketplace, your provider is often in another city, another country or another time zone. That is a strength, because you can choose from many more people. It also means you cannot walk to their desk and check how things are going. The good news is that a few simple habits make remote work smooth, and they work for any kind of service.</p>

<h2>Start with a clear kick-off</h2>
<p>At the start, spend a short call or a written exchange confirming the basics: the goal, the scope, the main steps with dates, who decides, and how you will communicate. Write the summary down and send it to the provider. This one message becomes the reference for the whole job. When a question comes up in week three, you both look at the same text.</p>

<h2>Agree on how and when you talk</h2>
<ul>
<li><strong>One main channel.</strong> Use the order or message thread for decisions, so everything is in one place. Scattered messages across several apps are easy to lose.</li>
<li><strong>Reply times.</strong> For example, "we answer within one working day". It removes the worry of silence.</li>
<li><strong>Time zones.</strong> Find the hours when you are both available and plan calls in that window. Say clearly which time zone you mean when you give a time.</li>
<li><strong>Holidays.</strong> Ask about days off in advance, yours and theirs. National holidays differ between countries.</li>
</ul>

<h2>Give feedback that can be used</h2>
<p>Good feedback is specific, kind and complete. "I don't like it" gives the provider nothing to work with. "The headline is hard to read on a phone, and I would like the colours closer to our logo" does. Try to collect all comments from everyone involved into one message, instead of sending small pieces over several days. And say what is working, too. People repeat what they hear is good.</p>
<p>When you give feedback, refer to the goal. "Our customers are mostly older people, so I would like bigger text" is easier to accept and act on than a personal preference.</p>

<h2>Review work in small steps</h2>
<p>Ask for early drafts or partial results, not only a final delivery. Looking at a rough version after a few days is much cheaper than discovering a misunderstanding at the end. For larger jobs, agree on checkpoints with dates. It also helps the provider, who gets direction before spending long on the wrong thing.</p>

<h2>Be quick with your own part</h2>
<p>The provider's schedule depends on yours. When you promised to send texts, photos or access, send them on time. When you are asked a question that blocks the work, answer it first. If you will be unavailable, say so early. A slow buyer is a common reason for a late project, and providers remember who made their work easy.</p>

<h2>Handle problems early and calmly</h2>
<p>If something looks wrong, say it as soon as you notice, in plain words and without blame: "I expected the draft on Tuesday and have not seen it. Is there a problem?" Most delays have simple causes and can be fixed when raised early. If a deadline will be missed, ask for a new date and the reason, and decide together what to do.</p>
<p>If the job is not going well and you cannot fix it, go back to what you wrote at the start. The agreed scope, dates and revisions are your common ground. Stay with the facts and ask what the provider proposes.</p>

<h2>Respect cultural and language differences</h2>
<p>Providers and buyers may use different languages, or the same language in different ways. Keep sentences short and clear, avoid jokes and idioms that do not translate, and confirm important points in writing. If something is unclear, ask a second time in a different way instead of assuming. Patience here pays back many times.</p>

<h2>Keep track of the order</h2>
<p>On SMEConnect, an accepted quote becomes an order that moves through simple steps: the provider starts the work, marks it delivered, and you confirm it as completed. Use these steps honestly. Confirm completion only after you have checked the result against what was agreed. If something is missing, say what, and give the provider a chance to fix it before you close the order.</p>

<h2>Finish well</h2>
<p>When the work is done, say thank you and leave an honest rating if the platform asks for it. Keep the files, passwords and documents you received in a safe place. If you were happy, tell the provider that you would like to work together again. A good remote relationship is one of the most valuable things a small business can build, and it begins with clear words, small steps and mutual respect.</p>
`,
	},
];

async function gql(query, variables, token) {
	const res = await fetch(API, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
		body: JSON.stringify({ query, variables }),
	});
	const json = await res.json();
	if (json.errors) throw new Error(json.errors.map((e) => e.message).join('; '));
	return json.data;
}

const words = (html) => html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

const login = await gql(
	`mutation($input: AdminLoginInput!){ adminLogin(input:$input){ token } }`,
	{ input: { userEmail: ADMIN_EMAIL, password: ADMIN_PASSWORD } },
);
const token = login.adminLogin.token;

for (const a of ARTICLES) {
	let exists = false;
	try {
		await gql(`query($slug:String!){ getArticleBySlug(slug:$slug){ _id } }`, { slug: a.slug });
		exists = true;
	} catch {
		/* not found: create it */
	}
	if (exists) {
		console.log(`skip (already there): ${a.slug}`);
		continue;
	}
	await gql(
		`mutation($input: CreateArticleInput!){ createArticle(input:$input){ _id slug status } }`,
		{
			input: {
				title: a.title,
				slug: a.slug,
				shortDescription: a.shortDescription,
				body: a.body.trim(),
				thumbnail: a.cover,
				articleCoverImage: a.cover,
				tags: a.tags,
				status: 'PUBLISHED',
				publishedAt: a.publishedAt,
			},
		},
		token,
	);
	console.log(`created: ${a.slug} (${words(a.body)} words)`);
}
