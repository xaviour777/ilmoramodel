-- Website referrals and affiliates. Run on a fresh local db after all migrations.
\set ON_ERROR_STOP 1
set role anon;
select public.demo_request('{"kind":"referral","school_name":"Bright School","contact_name":"Usman","phone":"03011112222","ref_name":"Ali Khan","ref_phone":"03213334444","ref_type":"influencer"}', '1.1.1.1')->>'ok' = 'true' as r1 \gset
select public.demo_request('{"kind":"referral","school_name":"Bright School","contact_name":"Usman","phone":"03011112222"}', '1.1.1.2')->>'error' = 'ref_name' as r2 \gset
select public.demo_request('{"kind":"referral","school_name":"Bright","contact_name":"Usman","phone":"03011112222","ref_name":"Ali","ref_phone":"0301-1112222"}', '1.1.1.2')->>'error' = 'same_phone' as r3 \gset
select public.demo_request('{"kind":"affiliate","contact_name":"Sara","phone":"03455556666","ref_type":"teacher"}', '1.1.1.3')->>'ok' = 'true' as r4 \gset
select public.demo_request('{"kind":"hack","school_name":"X School","contact_name":"Sara","phone":"03455556666"}', '1.1.1.3')->>'error' = 'kind' as r5 \gset
select public.demo_request('{"school_name":"Plain Demo","contact_name":"Zed","phone":"03007778888"}', '1.1.1.4')->>'ok' = 'true' as r6 \gset
reset role;
select (select count(*) from demo_requests where kind = 'referral' and ref_name = 'Ali Khan' and ref_phone = '03213334444' and ref_type = 'influencer') = 1
   and (select count(*) from demo_requests where kind = 'affiliate' and school_name like '(affiliate%' and ref_type = 'teacher' and ref_name is null) = 1
   and (select count(*) from demo_requests where kind = 'demo' and ref_name is null) = 1 as r7 \gset
\echo R :r1 :r2 :r3 :r4 :r5 :r6 :r7
