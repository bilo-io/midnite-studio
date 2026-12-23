# midnite-fleet

The PR family (`/midnite-check-yourself` and friends) is not in the kit: the self-review is the repo's own.

<<<<
- Opens the PR as a draft, self-reviews with `/midnite-check-yourself`, readies it, watches CI and fails
  fast: the first real failure cancels the rest of the run and gets fixed (`/midnite-orchestrate` §4).
====
- Opens the PR as a draft, self-reviews the diff with the repo's own review step, readies it, watches CI and fails
  fast: the first real failure cancels the rest of the run and gets fixed (`/midnite-orchestrate` §4).
>>>>
