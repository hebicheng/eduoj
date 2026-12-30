package com.eduoj.contest.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.entity.ContextProblemEntity;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.dao.DuplicateKeyException;

import java.time.OffsetDateTime;
import java.util.Map;

@Mapper
public interface ContextProblemMapper extends BaseMapper<ContextProblemEntity> {
    /** 分值由题面和测试点联动更新，不能用编辑前的题单快照覆盖。 */
    default void updateMetadata(ContextProblemEntity ref, Map<String, Object> patch) {
        if (ref.getAliasTitle() != null && ref.getAliasTitle().codePointCount(0, ref.getAliasTitle().length()) > 255) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目别名不能超过 255 个字符");
        }
        var fields = Wrappers.lambdaUpdate(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getId, ref.getId())
                .eq(ContextProblemEntity::getProblemId, ref.getProblemId())
                .eq(ContextProblemEntity::getContextId, ref.getContextId())
                .eq(ContextProblemEntity::getContextType, ref.getContextType())
                .set(patch.containsKey("label"), ContextProblemEntity::getLabel, ref.getLabel())
                .set(patch.containsKey("aliasTitle"), ContextProblemEntity::getAliasTitle, ref.getAliasTitle())
                .set(patch.containsKey("released"), ContextProblemEntity::getReleased, ref.getReleased())
                .set(patch.containsKey("weight"), ContextProblemEntity::getWeight, ref.getWeight())
                .set(ContextProblemEntity::getUpdatedAt, OffsetDateTime.now());
        try {
            if (update(null, fields) != 1) throw ApiException.conflict("题单已变更，请刷新后重试");
        } catch (DuplicateKeyException ex) {
            throw ApiException.conflict("题号已被占用");
        }
    }
}
