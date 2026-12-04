-- The most recent first
SELECT id
    , attempted
    , ip
    , username
    , success
FROM login_attempts
ORDER BY attempted DESC
    , id DESC
;
