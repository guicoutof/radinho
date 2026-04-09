/**
 * Test helper for verifying API routes during development
 * Run these tests in your browser console or use as reference for integration tests
 * 
 * Usage:
 * 1. Start the dev server: npm run dev
 * 2. Open browser console (F12)
 * 3. Copy-paste each test function and run
 */

/**
 * Test: Search API
 * Verify that YouTube search works correctly
 */
async function testSearchAPI() {
  console.log("🔍 Testing /api/search...");
  try {
    const response = await fetch("/api/search?q=rick+astley&maxResults=3");
    const data = await response.json();
    
    if (!data.success) {
      console.error("❌ Search failed:", data.error);
      return false;
    }
    
    if (!Array.isArray(data.data) || data.data.length === 0) {
      console.error("❌ No results returned");
      return false;
    }
    
    console.log("✅ Search API working!");
    console.log("Sample result:", data.data[0]);
    return true;
  } catch (error) {
    console.error("❌ Search error:", error);
    return false;
  }
}

/**
 * Test: Get Queue API
 * Verify that fetching queue works
 */
async function testGetQueueAPI() {
  console.log("🎵 Testing GET /api/songs...");
  try {
    const response = await fetch("/api/songs");
    const data = await response.json();
    
    if (!data.success) {
      console.error("❌ Get queue failed:", data.error);
      return false;
    }
    
    if (!Array.isArray(data.data)) {
      console.error("❌ Invalid response format");
      return false;
    }
    
    console.log("✅ Get queue API working!");
    console.log(`Queue has ${data.data.length} items`);
    if (data.data.length > 0) {
      console.log("First item:", data.data[0]);
    }
    return true;
  } catch (error) {
    console.error("❌ Get queue error:", error);
    return false;
  }
}

/**
 * Test: Add to Queue API
 * Verify that adding songs works
 */
async function testAddToQueueAPI() {
  console.log("➕ Testing POST /api/songs...");
  try {
    const response = await fetch("/api/songs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        videoId: "dQw4w9WgXcQ",
        title: "Rick Astley - Never Gonna Give You Up",
        djName: "TestUser",
        thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg",
      }),
    });
    
    const data = await response.json();
    
    if (!data.success) {
      console.error("❌ Add to queue failed:", data.error);
      return false;
    }
    
    if (!data.data?.id) {
      console.error("❌ No item returned");
      return false;
    }
    
    console.log("✅ Add to queue API working!");
    console.log("Created item with ID:", data.data.id);
    return data.data.id; // Return the ID for cleanup
  } catch (error) {
    console.error("❌ Add to queue error:", error);
    return false;
  }
}

/**
 * Test: Delete from Queue API
 * Verify that removing songs works
 */
async function testDeleteFromQueueAPI(songId) {
  console.log(`🗑️ Testing DELETE /api/songs/${songId}...`);
  try {
    const response = await fetch(`/api/songs/${songId}`, {
      method: "DELETE",
    });
    
    const data = await response.json();
    
    if (!data.success) {
      console.error("❌ Delete failed:", data.error);
      return false;
    }
    
    console.log("✅ Delete from queue API working!");
    console.log("Deleted item with ID:", data.data?.id);
    return true;
  } catch (error) {
    console.error("❌ Delete error:", error);
    return false;
  }
}

/**
 * Test: Validation errors
 * Verify that API validation works correctly
 */
async function testValidation() {
  console.log("🛡️ Testing validation...");
  
  // Test missing search query
  try {
    const response = await fetch("/api/search");
    const data = await response.json();
    if (data.success) {
      console.error("❌ Should have failed with missing query");
      return false;
    }
    console.log("✅ Search validation working (missing query rejected)");
  } catch (error) {
    console.error("❌ Validation test error:", error);
    return false;
  }
  
  // Test missing required fields in POST
  try {
    const response = await fetch("/api/songs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "No video ID",
        // Missing videoId and djName
      }),
    });
    const data = await response.json();
    if (data.success) {
      console.error("❌ Should have failed with missing fields");
      return false;
    }
    console.log("✅ POST validation working (missing fields rejected)");
  } catch (error) {
    console.error("❌ POST validation error:", error);
    return false;
  }
  
  // Test invalid ID in DELETE
  try {
    const response = await fetch("/api/songs/invalid-id", {
      method: "DELETE",
    });
    const data = await response.json();
    if (data.success) {
      console.error("❌ Should have failed with invalid ID");
      return false;
    }
    console.log("✅ DELETE validation working (invalid ID rejected)");
  } catch (error) {
    console.error("❌ DELETE validation error:", error);
    return false;
  }
  
  return true;
}

/**
 * Run all tests in sequence
 */
async function runAllTests() {
  console.log("🚀 Starting API Route Tests...\n");
  
  // Test validation first
  const validationPass = await testValidation();
  console.log("");
  
  // Test read operations
  const searchPass = await testSearchAPI();
  console.log("");
  
  const getQueuePass = await testGetQueueAPI();
  console.log("");
  
  // Test write operations
  const itemId = await testAddToQueueAPI();
  console.log("");
  
  if (itemId) {
    const deletePass = await testDeleteFromQueueAPI(itemId);
    console.log("");
  }
  
  // Summary
  console.log("📊 Test Summary:");
  console.log(`✅ Validation: ${validationPass ? "PASS" : "FAIL"}`);
  console.log(`✅ Search: ${searchPass ? "PASS" : "FAIL"}`);
  console.log(`✅ Get Queue: ${getQueuePass ? "PASS" : "FAIL"}`);
  console.log(`✅ Add to Queue: ${itemId ? "PASS" : "FAIL"}`);
}

// Export for use in other contexts
export {
  testSearchAPI,
  testGetQueueAPI,
  testAddToQueueAPI,
  testDeleteFromQueueAPI,
  testValidation,
  runAllTests,
};
