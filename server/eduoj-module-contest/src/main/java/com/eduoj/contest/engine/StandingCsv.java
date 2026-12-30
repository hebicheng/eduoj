package com.eduoj.contest.engine;

import com.eduoj.contest.dto.StandingView;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 按已授权的榜单快照导出，题目列和成绩始终取自同一份数据。 */
public final class StandingCsv {
    private StandingCsv() {}

    public static String format(StandingView board) {
        List<StandingView.ProblemStatView> problems = board.getProblemStats() == null ? List.of() : board.getProblemStats();
        boolean oi = "OI".equalsIgnoreCase(board.getFormat());

        StringBuilder sb = new StringBuilder();
        sb.append("rank,userId,username,realName,className,virtual,");
        sb.append(oi ? "totalScore,scoreTimeMs" : "solved,penalty");
        for (StandingView.ProblemStatView p : problems) {
            sb.append(',').append(csv(p.getLabel()));
        }
        sb.append('\n');

        for (StandingView.StandingRowView row : board.getRows()) {
            sb.append(row.getRank() == null ? "" : row.getRank()).append(',')
              .append(csv(row.getUserId())).append(',')
              .append(csv(row.getUsername())).append(',')
              .append(csv(row.getRealName())).append(',')
              .append(csv(row.getClassName())).append(',')
              .append(row.isVirtual()).append(',');
            if (oi) {
                sb.append(row.getTotalScore() == null ? 0 : row.getTotalScore()).append(',')
                  .append(row.getScoreTimeMs() == null ? "" : row.getScoreTimeMs());
            } else {
                sb.append(row.getSolved() == null ? 0 : row.getSolved()).append(',')
                  .append(row.getPenalty() == null ? 0 : row.getPenalty());
            }
            for (StandingView.ProblemStatView p : problems) {
                Object cell = row.getCells() == null ? null : row.getCells().get(p.getLabel());
                sb.append(',').append(csv(cellSummary(cell, oi)));
            }
            sb.append('\n');
        }
        return sb.toString();
    }

    private static String cellSummary(Object cell, boolean oi) {
        if (oi && cell instanceof Number score) return score.toString();
        if (!(cell instanceof Map<?, ?> map)) return "";
        String state = Objects.toString(map.get("state"), "");
        if ("empty".equals(state)) return "";
        if ("pend".equals(state)) return "PEND";
        if ("ac".equals(state)) {
            return "AC " + Objects.toString(map.get("time"), "") + (Objects.equals(map.get("wrong"), 0) ? "" : "(+" + map.get("wrong") + ")");
        }
        if ("score".equals(state) || oi) {
            return Objects.toString(map.get("score"), "");
        }
        if ("wa".equals(state)) return "-" + Objects.toString(map.get("tries"), "");
        return "";
    }

    private static String csv(Object raw) {
        if (raw == null) return "";
        String value = String.valueOf(raw);
        if (value.contains(",") || value.contains("\"") || value.contains("\n") || value.contains("\r")) {
            return "\"" + value.replace("\"", "\"\"") + "\"";
        }
        return value;
    }
}
