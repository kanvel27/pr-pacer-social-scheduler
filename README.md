# PR Pacer free hosted refill

Active at https://github.com/kanvel27/pr-pacer-social-scheduler . The initial hosted run succeeded on November 8, 2026 and scheduled five real, approved Instagram carousels for December 21–25, preserving all six ordered images, captions and automatic publishing. Provider readback independently confirmed those dates.

This worker schedules only existing, approved Buffer drafts. Its dated plan covers 55 TikTok drafts (November 20–January 17 at 6 PM America/Chicago) and eleven Instagram drafts (December 21–31 at 10 AM). It excludes every date owned by Metricool. It never creates a post, retries a failed publication, changes slide order, or publishes a missed post as catch-up content.

The public repository contains only this worker, its explicitly synthetic automated tests, workflow, and public promotional captions/dates with provider post/media identifiers. No app source, user records, account email, or credentials belong in repository files. The owner-approved PR Pacer Buffer key is stored in GitHub's encrypted repository secret `BUFFER_API_KEY`. It has only `account:read`, `posts:read` and `posts:write`; it expires February 6, 2027.

The workflow uses a standard public-repository Ubuntu runner, which GitHub documents as free. It does not use paid services, artifacts, caches, or a private-repository runner allowance. The active campaign refill timing is listed below. The fixed publication dates are in Central time. The campaign stops adding posts after January 17 and checks final delivery states through January 19. GitHub scheduled runs can be delayed; Buffer holds the next ten accepted posts per channel in advance.

Thirteen synthetic operational tests pass. Real qualification includes authenticated account/channel/draft reads, preserving five existing Instagram posts during migration to Metricool, a full TikTok payload accepted on an existing approved draft (which remained a draft), and the hosted scheduling/readback of five real Instagram posts. A scheduled queue entry is not evidence that a future post has published.

## Maintenance state

All sixty-six refill entries are pinned to existing draft/post IDs and ordered media URLs. All sixty second-month platform posts are uploaded and reconciled against the approved captions and ordered image packs. Twenty-nine second-month topics use six slides; the weight-and-pace topic uses seven. Three later follow-up posts add a six-slide gym-phone opinion piece and seven-slide run-club and HYROX posts for January9–11. Two seven-slide research posts about slower-pace supershoes and bicarbonate follow on January15 and17; earlier independent Instagram posts occupy other dates. The shoe post uses an actual manufacturer photograph, with credit, and no generated shoe. Every post ends with the PR Pacer download slide. Preparation status is printed on every run. A missing future draft is never silently recreated by this worker.

The owner-facing local receipt lives outside this public repository. This hosted worker replaces the old local refill. Provider errors and uncertain TikTok results require native-profile verification before any retry. Delivery checks cover both entire campaign queues, including the initial ten TikTok posts that are outside the refill plan.

## Commands

- `node --test refill.test.mjs`: synthetic safeguards only.
- `BUFFER_API_KEY=... node refill.mjs`: authenticated read-only verification; keep secrets out of shell history and logs.
- `BUFFER_API_KEY=... node refill.mjs --apply`: schedule matching approved existing drafts into available free queue slots, then read back exact dates, captions and media order.

## Approved extension on November 29, 2026

The owner approved two additional carousels: the seven-slide 3/4/5/6-day running split and six-slide seven-day-running post. Instagram is scheduled in Metricool on January 18 and19 at 10 AM Chicago. Their two TikTok drafts were created, read back and pinned in plan.json for those dates at 6 PM Chicago. They are handled by the same free hosted refill. The current plan has 72 entries (61 TikTok and11 Instagram); other Instagram dates are owned by Metricool. The final planned publication is January19, with delivery monitoring through January21. All16 scheduling safeguard tests pass. One-time preparation scripts were removed after verified draft creation.

## December 8 video schedule

The initial batch paired 24 noon Central TikTok videos with separate 6 p.m. slideshows. On December 11 the owner put the 22 remaining videos on hold. Their media and drafts are retained for review. The two published records and the approved slideshows are still tracked. The hosted worker uses the current dated plan as its scheduling list. Restore a held video to the plan only after the owner approves the exact cut and its schedule.

## January extension

Six additional TikTok-only videos at noon are paired with five-slide carousels on TikTok and Instagram at 6 p.m. Central on January 20, 22, 24, 26, 28 and 30, 2027. All previous post IDs and dates are preserved. The hosted job batches refills every 72 hours at 7:17 a.m. Central, starting December 12 after the December 9 seed and continuing through the final February 1 check. The explicit monthly dates preserve spacing at the year boundary. Extend the trigger dates if the approved campaign is extended. Manual recovery and plan-change runs remain available.

## December 16 carousel replacement

All 58 future Buffer carousel records were checked in place against the replacement artwork before returning them to the dated list. Metricool manages the other 23 Instagram posts. Retire the former split covers and all divided interior slides. Use full-frame editorial compositions and credited real products, keeping the original topic. Never restore from a superseded plan. The December 8 video hold remains in effect.

### Publishing updates for December 17

All future PR Pacer media must use the approved standalone PR Pacer wordmark at its original proportions. Verify the rendered media and its final frame before queueing. Instagram carousels use full-bleed 1080 × 1350 slides, including the download slide. Videos use full-frame 9:16. Preserve existing approval holds.

Keep Instagram empty throughout December 18, 2026 in America/Chicago. The owner is posting the heart Reel manually. Do not backfill Instagram with the held Side Stitch Reel or caffeine carousel. Other channels retain their own dates.
