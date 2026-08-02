package handler

import (
	"mime/multipart"
	"net/http"

	"github.com/criyle/go-judge/internal/oj/model"
	"github.com/criyle/go-judge/internal/oj/testcase"
	"github.com/gin-gonic/gin"
)

// TestcaseHandler handles testcase upload and deletion.
type TestcaseHandler struct {
	manager *testcase.Manager
}

// NewTestcaseHandler creates a new testcase handler.
func NewTestcaseHandler(mgr *testcase.Manager) *TestcaseHandler {
	return &TestcaseHandler{manager: mgr}
}

// HandleUpload handles POST /api/testcase/upload.
func (h *TestcaseHandler) HandleUpload(c *gin.Context) {
	tcID := c.PostForm("tcId")
	if tcID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tcId is required"})
		return
	}
	if err := testcase.ValidateID("tcId", tcID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid multipart form: " + err.Error()})
		return
	}

	// Find mate.json. File form field names are the canonical names stored on disk.
	var mateFile *multipart.FileHeader
	files := make(map[string]*multipart.FileHeader)
	for fieldName, fhList := range form.File {
		for _, fh := range fhList {
			if len(fhList) > 1 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "duplicate file field: " + fieldName})
				return
			}
			if fieldName == "mate.json" {
				mateFile = fh
			} else {
				files[fieldName] = fh
			}
		}
	}
	if mateFile == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "mate.json is required"})
		return
	}

	files["mate.json"] = mateFile

	_, resp, err := h.manager.SaveUpload(tcID, mateFile, files)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, resp)
}

// HandleDelete handles DELETE /api/testcase/:tcId.
func (h *TestcaseHandler) HandleDelete(c *gin.Context) {
	tcID := c.Param("tcId")
	if tcID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tcId is required"})
		return
	}
	if err := testcase.ValidateID("tcId", tcID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := h.manager.Delete(tcID); err != nil {
		c.JSON(http.StatusNotFound, model.DeleteResponse{
			TcID:    tcID,
			Deleted: false,
		})
		return
	}

	c.JSON(http.StatusOK, model.DeleteResponse{
		TcID:    tcID,
		Deleted: true,
	})
}
