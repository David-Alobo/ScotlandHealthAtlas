# Competition entry: draft text

Draft for The Data Lab's data visualisation competition 2026, "Telling Scotland's health story"
(submission form open 25 November 2026 to 15 January 2027). Every number below is in the live atlas
and in the saved results tables. Edit freely before pasting into the form.

## Title

Same country, different risks: the Scotland Health Atlas

## Link

https://david-alobo.github.io/ScotlandHealthAtlas/ (public, no account needed; works on phones)

Also available: the poster (`docs/poster/poster.pdf`), a 4-minute video tour
(`docs/video/atlas-tour.mp4`), a paper with the methods (`paper/main.pdf`) and all the code and
tables at https://github.com/David-Alobo/ScotlandHealthAtlas.

## Who it is for

Anyone who lives in Scotland, and the people who plan its health services. A reader can type their
postcode and follow their own neighbourhood through the whole story.

## The story (about 150 words)

Where you live shapes how often you end up in A&E and your risk of dying of poisoning; how old you
are shapes your risk from a fall. People in the most deprived fifth of neighbourhoods go to A&E
1.9 times as often as people in the least deprived fifth, at the same age and sex, and that gap has
held every year since 2018. Councils with more deprived neighbourhoods have more poisoning deaths,
while 87% of people who die after a fall are 75 or older, wherever they live. Waiting in A&E tells a
second story: 91% of the long fall in the share seen within 4 hours is shared by every emergency
department, but month to month about two thirds of the ups and downs are each department's own, and
children's departments are under pressure earlier, in November and December. Two kinds of problem
need two kinds of answer: work in places for poisoning, and help that reaches older people
everywhere for falls.

## What it means for decisions

- Poisoning deaths are concentrated where deprivation is, so work in those places reaches much of
  the risk; falls are spread across older people everywhere, so they need help that reaches older
  people wherever they live.
- The long decline in A&E waits is shared across Scotland, so it needs action across Scotland; most
  month-to-month swings are local, so their causes are worth looking for locally.
- Children's departments come under pressure earlier in the winter, which matters for planning
  winter care for children (a pattern found while exploring, still to be confirmed).
- Practices in the most deprived areas have about as many GPs per patient but 13% less GP time,
  where A&E use is highest.

## Public Health Scotland's strategy drivers it speaks to

- **Equitable access to health and care:** A&E use by deprivation, waiting times, GP time per patient.
- **Strengthening places and communities:** neighbourhood and council views, find-your-area.
- **A prevention-focused system:** falls (an outcome of age) and poisoning (an outcome of place) call
  for different prevention.
- **Improving social and economic factors:** every comparison is by the Scottish Index of Multiple
  Deprivation.

## Data

- All three Public Health Scotland datasets in the package: A&E activity and demographics,
  unintentional injuries (admissions and deaths), community prescribing.
- Other public data: NRS small area population estimates (rates standardised for age and sex);
  Scottish Index of Multiple Deprivation 2020v2 and data zone boundaries (Scottish Government, Open
  Government Licence); GP Workforce Survey 2025 (NHS Education for Scotland) and practice list sizes
  (Public Health Scotland, April 2025).

## How the numbers were checked

- Rates standardised for age and sex, with 95% intervals; councils are only called above or below
  Scotland when their interval excludes Scotland's rate.
- The injury figures reproduce Public Health Scotland's published totals (deaths exactly, admissions
  within 2%).
- An apparent narrowing of the A&E gap was tested against the growing share of attendances with
  unknown deprivation and is not claimed.
- Fewer than 20 deaths are not shown as a rate; small departments' monthly figures are corrected for
  chance.
- Every number on the page is read from saved results tables by tested code; nothing is typed by
  hand.

## Use of AI (declaration)

I used Claude (Anthropic), an AI assistant, throughout this project, under my direction. It wrote
most of the analysis code (Python), the web atlas (JavaScript), the tests, the figures and first
drafts of the text, which I reviewed and edited. I chose the questions, the story, the audience and
the design, checked the results against Public Health Scotland's published figures, and decided
what to claim and what not to. All analysis runs from code in the public repository, so every
number can be reproduced. No AI-generated data or images are used: every chart is drawn from the
Public Health Scotland data and the public sources listed above.
