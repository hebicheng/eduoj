-- V7: 历史 testcase 上传时 buildMate 把每个 case score 写死 100（多 case 下总分 != 100）。
-- 仅修复"每个 case 都是 100 分"的脏数据（旧代码遗留的标志）；其余按教师自定义分值保留。
-- 算法：每点 = base + (i < remainder ? 1 : 0), base=100/n, remainder=100-base*n

DO $$
DECLARE
    r          RECORD;
    tc         JSONB;
    tcs        JSONB;
    result     JSONB;
    pos        INTEGER;
    n          INTEGER;
    base       INTEGER;
    remainder  INTEGER;
    all_hundred BOOLEAN;
BEGIN
    FOR r IN SELECT id, mate_json FROM problem_testcase
             WHERE mate_json ? 'testcases'
               AND jsonb_array_length(mate_json -> 'testcases') > 0
    LOOP
        n := jsonb_array_length(r.mate_json -> 'testcases');

        -- 唯一识别"旧代码写死" → 每个 case score 都是 100
        all_hundred := TRUE;
        FOR tc IN SELECT * FROM jsonb_array_elements(r.mate_json -> 'testcases')
        LOOP
            IF (tc ->> 'score')::int IS DISTINCT FROM 100 THEN
                all_hundred := FALSE;
                EXIT;
            END IF;
        END LOOP;
        IF NOT all_hundred THEN CONTINUE; END IF;

        base      := 100 / n;
        remainder := 100 - base * n;
        result    := '[]'::jsonb;
        pos       := 0;

        FOR tc IN SELECT * FROM jsonb_array_elements(r.mate_json -> 'testcases')
        LOOP
            tc := jsonb_set(tc, '{score}', to_jsonb(base + (CASE WHEN pos < remainder THEN 1 ELSE 0 END)));
            result := result || jsonb_build_array(tc);
            pos := pos + 1;
        END LOOP;

        UPDATE problem_testcase
        SET mate_json = jsonb_set(r.mate_json, '{testcases}', result)
        WHERE id = r.id;
    END LOOP;
END $$;
