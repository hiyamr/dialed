-- The best-liked grind for each bag. Put your own Cognito user id in the WHERE line.
SELECT bean_name,
       roaster,
       grinder,
       grind,
       count(*)                           AS shots,
       count(rating)                      AS rated_shots,
       round(avg(rating), 2)              AS mean_liking,
       approx_percentile(seconds, 0.5)    AS median_seconds,
       round(avg(yield_g / dose_g), 2)    AS mean_ratio
FROM   dialed.shots
WHERE  "user" = 'REPLACE-WITH-YOUR-COGNITO-SUB'
GROUP  BY bean_name, roaster, grinder, grind
HAVING count(rating) >= 2
ORDER  BY bean_name, mean_liking DESC, shots DESC;
