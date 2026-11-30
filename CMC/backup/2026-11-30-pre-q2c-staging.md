# omsaze-staging (cbklbucvidcutshhmwjy) configuration backup before the corporate-q2c recovery, 30 Nov 2026 16:25Z

Defect: admin-q2c.html returns "Failed to fetch" because the edge function corporate-q2c does not exist on staging.
Verified at 16:23Z: `list_edge_functions` has 16 functions and no corporate-q2c. The Q2C database package is also absent:
the last applied migration is 20261127213834 (omsaze_erp_time_management_foundation); 202611290001..202611300022 are not applied.

## Edge functions (unchanged by this recovery)
| slug | version | verify_jwt | ezbr_sha256 |
|---|---|---|---|
| exam-payment | 22 | true | 02b94c4373352bca7cc2f6f26851244669362dd088f1c7430025f957574d70ac |
| exam-payment-webhook | 13 | false | 39035c1a17b442c943aad95d0c561b1eb2da14998f0613e68a441671cdbe9766 |
| university-challenge | 17 | true | f5cb7e95d9f33db3da84fefbcb5ff1d871983b4c3f8418d2f7b15b305bcb95fa |
| submit-university-test | 32 | true | 80f782e054ab9689a91e7ade8e231939253b6c3cdf23fea63b6103ed69eb6b3d |
| start-university-test | 34 | true | 55dee057c42faedd9b20ace4c51901498b7d71844f055aaeb7e9e904c8071ac9 |
| paymob-test | 20 | false | 1664ec46f699fe088728b22d2af5e6cb5de2922d161573e302c0287b6c11bad4 |
| paymob-test-webhook | 18 | false | 5fbfd3d1010ee75987c2563f7ff0bb1bd0cf546e554f0b963388f60adae6f4c9 |
| email-verification | 39 | false | ffa46f53b9b69b01bb4875b765b68629aca7e7fe0f9263a6b90f73ca3a2d439c |
| verification-email-hook | 37 | false | 867bb78eb280b5a8897a257d753d7ea9f01671ff7147aa6b7693f85e00e1aa37 |
| admin-analytics | 6 | false | 1de58164a41baa3d373dc762b60d21536319cb462270a7d6f163d7fe2fa628e3 |
| qa-cycle | 27 | false | 7363b77716c6fc3c8ba74f10113fb35b3c0f2b4e1ac4a6d1650479ef981bde4c |
| qa-cycle-webhook | 24 | false | 57e99336d463d820bd13cdee135470c03517b753134c31f9b8c49e8eab648b0d |
| human-check | 6 | false | 081ffc2bf5f113220192ba2d9358590dbb438c157592f6ff21a6fc04250f5cec |
| staging-owner-totals | 5 | false | 9887fd95a4ef2a3b1618d832a91d0c092cc5332e7d79174ebf2da49e8e6ae11e |
| payment-dashboard | 5 | false | e06ad63c66c294da1906d333ca4e6b5f869cf50042a328a1047aa02ede804ae5 |
| track-visit | 6 | false | 33bf5cb494a194466672880056a39d10dea271a42e50cc35049b85dacd1ef43f |

## Database functions the package replaces (md5 of pg_get_functiondef, before)
assert_exam_price_quote 052a4642cb1867e73d373e6f4b2cc015 · assert_sandbox_usd_quote 55e5a5ddb32ee1a5c1fd2f826b4afd72 ·
attach_exam_payment 0a11b58314c8722ee31f3d3d6d21b508 · corporate_mark_request_paid b48cb1e4af935aa783a3c25ac23d522f ·
current_corporate_price a9522239250857d921352167898f3426 · current_exam_price 9cff3b4ffebcde7d16eab0724939fee3 ·
exam_price_variable 68ba68cbbb5407c32170328092e5b6b4 · record_exam_payment_event 95225d72f7f14a7ade078af9189daef0 ·
reserve_exam_payment a436073322390c58a438904509c97c29 · set_corporate_price da249bcf0c6b08a5e892bbe72757b3da ·
set_exam_price 7fc4fbb7b20fb0692ce34e19134d7490

Full definitions, privileges and table shapes: table `public.cmc_backup_oms_mnd_261130_snapshot`, written by
`supabase/migrations/202611290000_cmc_snapshot.sql` before any other change; `202611290000_cmc_restore.sql` puts them back
and `cmc_snapshot_verify()` proves the restore.

## Row counts before
exam_payments 23 (16 paid) · corporate_service_requests 1 · corporate_accounts 2 · exam_price_history 4 · corporate_price_history 0 ·
storage buckets 0 · extensions: plpgsql, pg_stat_statements, uuid-ossp, pgcrypto, supabase_vault (no pg_cron / pg_net)

## Web
dev.omsaze.com = Vercel project omsaze-corporate-navy-preview, branch develop (402ec97, no admin-q2c.html before this recovery).
