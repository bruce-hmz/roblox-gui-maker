-- Roblox GUI Maker — Studio Sync Companion Plugin (v2)
-- Supports two modes in one transparent single-file .lua plugin:
--   1. Live Sync (optional): pairs with https://robloxguimaker.app/editor via a 6-character code
--      over https://sync.robloxguimaker.app and updates your ScreenGui in-place (preserving your scripts).
--   2. Offline Paste (zero-network): paste v1 JSON from "Copy Plugin JSON" without any HTTP calls.
-- Security guarantees: zero external module loading, zero dynamic code eval, zero telemetry,
-- and zero network requests unless you explicitly click "Connect Live Sync".

local ChangeHistoryService = game:GetService("ChangeHistoryService")
local HttpService = game:GetService("HttpService")
local Selection = game:GetService("Selection")
local StarterGui = game:GetService("StarterGui")

local SYNC_RELAY_URL = "https://sync.robloxguimaker.app"
local ATTR_SCENE_ID = "RGM_SceneId"
local ATTR_NODE_ID = "RGM_NodeId"
local ATTR_MANAGED = "RGM_Managed"

local toolbar = plugin:CreateToolbar("Roblox GUI Maker")
local toggleButton = toolbar:CreateButton(
	"Studio Sync",
	"Live-sync or paste Roblox GUI Maker scenes into Studio with Undo support",
	"rbxassetid://4458901886"
)

local widgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Float,
	false,
	false,
	430,
	420,
	340,
	320
)

local widget = plugin:CreateDockWidgetPluginGui("RobloxGuiMakerSyncWidget", widgetInfo)
widget.Title = "Roblox GUI Maker — Studio Sync v2"

local COLOR_BG = Color3.fromRGB(17, 19, 28)
local COLOR_PANEL = Color3.fromRGB(25, 27, 36)
local COLOR_RAISED = Color3.fromRGB(36, 40, 54)
local COLOR_LINE = Color3.fromRGB(45, 49, 63)
local COLOR_INK = Color3.fromRGB(225, 225, 239)
local COLOR_INK_DIM = Color3.fromRGB(190, 199, 212)
local COLOR_INK_MUTE = Color3.fromRGB(137, 145, 157)
local COLOR_PRIMARY = Color3.fromRGB(0, 162, 255)
local COLOR_ON_PRIMARY = Color3.fromRGB(0, 29, 52)
local COLOR_FOCUS = Color3.fromRGB(153, 203, 255)
local COLOR_SUCCESS = Color3.fromRGB(76, 221, 177)
local COLOR_DANGER = Color3.fromRGB(248, 113, 113)

local function addCorner(parent, radius)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius)
	c.Parent = parent
	return c
end

local rootFrame = Instance.new("Frame")
rootFrame.Size = UDim2.fromScale(1, 1)
rootFrame.BackgroundColor3 = COLOR_BG
rootFrame.BorderSizePixel = 0
rootFrame.Parent = widget

local rootPadding = Instance.new("UIPadding")
rootPadding.PaddingTop = UDim.new(0, 12)
rootPadding.PaddingBottom = UDim.new(0, 12)
rootPadding.PaddingLeft = UDim.new(0, 12)
rootPadding.PaddingRight = UDim.new(0, 12)
rootPadding.Parent = rootFrame

-- Tab bar (Live Sync | Offline Paste)
local tabBar = Instance.new("Frame")
tabBar.Size = UDim2.new(1, 0, 0, 30)
tabBar.BackgroundColor3 = COLOR_PANEL
tabBar.BorderSizePixel = 0
tabBar.Parent = rootFrame
addCorner(tabBar, 6)

local liveTabBtn = Instance.new("TextButton")
liveTabBtn.Size = UDim2.new(0.5, -2, 1, -4)
liveTabBtn.Position = UDim2.new(0, 2, 0, 2)
liveTabBtn.BackgroundColor3 = COLOR_RAISED
liveTabBtn.BorderSizePixel = 0
liveTabBtn.Font = Enum.Font.GothamBold
liveTabBtn.TextSize = 12
liveTabBtn.TextColor3 = COLOR_INK
liveTabBtn.Text = "Live Sync (1-Click)"
liveTabBtn.Parent = tabBar
addCorner(liveTabBtn, 5)

local offlineTabBtn = Instance.new("TextButton")
offlineTabBtn.Size = UDim2.new(0.5, -2, 1, -4)
offlineTabBtn.Position = UDim2.new(0.5, 0, 0, 2)
offlineTabBtn.BackgroundColor3 = COLOR_PANEL
offlineTabBtn.BorderSizePixel = 0
offlineTabBtn.Font = Enum.Font.GothamMedium
offlineTabBtn.TextSize = 12
offlineTabBtn.TextColor3 = COLOR_INK_MUTE
offlineTabBtn.Text = "Offline Paste (0 HTTP)"
offlineTabBtn.Parent = tabBar
addCorner(offlineTabBtn, 5)

-- Shared Target toggle
local targetMode = "StarterGui"

local targetButton = Instance.new("TextButton")
targetButton.Position = UDim2.new(0, 0, 0, 38)
targetButton.Size = UDim2.new(1, 0, 0, 28)
targetButton.BackgroundColor3 = COLOR_RAISED
targetButton.BorderSizePixel = 0
targetButton.Font = Enum.Font.GothamMedium
targetButton.TextSize = 12
targetButton.TextColor3 = COLOR_FOCUS
targetButton.Text = "Target: StarterGui (click to toggle Selected Instance)"
targetButton.Parent = rootFrame
addCorner(targetButton, 6)

targetButton.MouseButton1Click:Connect(function()
	if targetMode == "StarterGui" then
		targetMode = "Selected"
		targetButton.Text = "Target: Selected Instance (click to switch to StarterGui)"
	else
		targetMode = "StarterGui"
		targetButton.Text = "Target: StarterGui (click to toggle Selected Instance)"
	end
end)

-- Shared status line at bottom
local statusLabel = Instance.new("TextLabel")
statusLabel.Position = UDim2.new(0, 0, 1, -22)
statusLabel.Size = UDim2.new(1, 0, 0, 22)
statusLabel.BackgroundTransparency = 1
statusLabel.Font = Enum.Font.Gotham
statusLabel.TextSize = 11
statusLabel.TextXAlignment = Enum.TextXAlignment.Left
statusLabel.TextTruncate = Enum.TextTruncate.AtEnd
statusLabel.TextColor3 = COLOR_INK_DIM
statusLabel.Text = "Ready — click Connect Live Sync or switch to Offline Paste."
statusLabel.Parent = rootFrame

local function setStatus(text, color)
	statusLabel.Text = text
	statusLabel.TextColor3 = color or COLOR_INK_DIM
end

-- ---- Live Sync Panel -------------------------------------------------------

local livePanel = Instance.new("Frame")
livePanel.Position = UDim2.new(0, 0, 0, 74)
livePanel.Size = UDim2.new(1, 0, 1, -104)
livePanel.BackgroundTransparency = 1
livePanel.Parent = rootFrame

local liveHint = Instance.new("TextLabel")
liveHint.Size = UDim2.new(1, 0, 0, 34)
liveHint.BackgroundTransparency = 1
liveHint.Font = Enum.Font.Gotham
liveHint.TextSize = 12
liveHint.TextWrapped = true
liveHint.TextXAlignment = Enum.TextXAlignment.Left
liveHint.TextYAlignment = Enum.TextYAlignment.Top
liveHint.TextColor3 = COLOR_INK_DIM
liveHint.Text = "Click Connect to generate a 6-char pairing code, then enter it in robloxguimaker.app/editor → Studio Sync."
liveHint.Parent = livePanel

local codeCard = Instance.new("Frame")
codeCard.Position = UDim2.new(0, 0, 0, 40)
codeCard.Size = UDim2.new(1, 0, 0, 82)
codeCard.BackgroundColor3 = COLOR_PANEL
codeCard.BorderSizePixel = 1
codeCard.BorderColor3 = COLOR_LINE
codeCard.Parent = livePanel
addCorner(codeCard, 8)

local codeCaption = Instance.new("TextLabel")
codeCaption.Position = UDim2.new(0, 12, 0, 8)
codeCaption.Size = UDim2.new(1, -24, 0, 16)
codeCaption.BackgroundTransparency = 1
codeCaption.Font = Enum.Font.GothamBold
codeCaption.TextSize = 10
codeCaption.TextXAlignment = Enum.TextXAlignment.Left
codeCaption.TextColor3 = COLOR_INK_MUTE
codeCaption.Text = "PAIRING CODE (CLICK CODE TO SELECT & COPY)"
codeCaption.Parent = codeCard

local codeBox = Instance.new("TextBox")
codeBox.Position = UDim2.new(0, 12, 0, 28)
codeBox.Size = UDim2.new(1, -24, 0, 44)
codeBox.BackgroundTransparency = 1
codeBox.BorderSizePixel = 0
codeBox.Font = Enum.Font.Code
codeBox.TextSize = 28
codeBox.TextColor3 = COLOR_FOCUS
codeBox.TextXAlignment = Enum.TextXAlignment.Center
codeBox.ClearTextOnFocus = false
codeBox.TextEditable = false
codeBox.Text = "— — — — — —"
codeBox.Parent = codeCard

local syncMode = "upsert"

local modeButton = Instance.new("TextButton")
modeButton.Position = UDim2.new(0, 0, 0, 132)
modeButton.Size = UDim2.new(1, 0, 0, 28)
modeButton.BackgroundColor3 = COLOR_RAISED
modeButton.BorderSizePixel = 0
modeButton.Font = Enum.Font.GothamMedium
modeButton.TextSize = 12
modeButton.TextColor3 = COLOR_INK_DIM
modeButton.Text = "Update Mode: In-Place (preserves your custom scripts)"
modeButton.Parent = livePanel
addCorner(modeButton, 6)

modeButton.MouseButton1Click:Connect(function()
	if syncMode == "upsert" then
		syncMode = "new"
		modeButton.Text = "Update Mode: Create New Copy each push"
	else
		syncMode = "upsert"
		modeButton.Text = "Update Mode: In-Place (preserves your custom scripts)"
	end
end)

local connectButton = Instance.new("TextButton")
connectButton.Position = UDim2.new(0, 0, 1, -38)
connectButton.Size = UDim2.new(1, 0, 0, 36)
connectButton.BackgroundColor3 = COLOR_PRIMARY
connectButton.BorderSizePixel = 0
connectButton.Font = Enum.Font.GothamBold
connectButton.TextSize = 13
connectButton.TextColor3 = COLOR_ON_PRIMARY
connectButton.Text = "Connect Live Sync"
connectButton.Parent = livePanel
addCorner(connectButton, 8)

-- ---- Offline Paste Panel ---------------------------------------------------

local offlinePanel = Instance.new("Frame")
offlinePanel.Position = UDim2.new(0, 0, 0, 74)
offlinePanel.Size = UDim2.new(1, 0, 1, -104)
offlinePanel.BackgroundTransparency = 1
offlinePanel.Visible = false
offlinePanel.Parent = rootFrame

local jsonBox = Instance.new("TextBox")
jsonBox.Position = UDim2.new(0, 0, 0, 0)
jsonBox.Size = UDim2.new(1, 0, 1, -46)
jsonBox.BackgroundColor3 = COLOR_PANEL
jsonBox.BorderSizePixel = 1
jsonBox.BorderColor3 = COLOR_LINE
jsonBox.Font = Enum.Font.Code
jsonBox.TextSize = 12
jsonBox.TextColor3 = COLOR_INK
jsonBox.PlaceholderColor3 = COLOR_INK_MUTE
jsonBox.PlaceholderText = '{"format":"roblox-gui-maker","version":1,"scene":[...]}'
jsonBox.Text = ""
jsonBox.ClearTextOnFocus = false
jsonBox.MultiLine = true
jsonBox.TextWrapped = true
jsonBox.TextXAlignment = Enum.TextXAlignment.Left
jsonBox.TextYAlignment = Enum.TextYAlignment.Top
jsonBox.Parent = offlinePanel

local buildButton = Instance.new("TextButton")
buildButton.Position = UDim2.new(0, 0, 1, -38)
buildButton.Size = UDim2.new(1, 0, 0, 36)
buildButton.BackgroundColor3 = COLOR_PRIMARY
buildButton.BorderSizePixel = 0
buildButton.Font = Enum.Font.GothamBold
buildButton.TextSize = 13
buildButton.TextColor3 = COLOR_ON_PRIMARY
buildButton.Text = "Build in Studio (Offline)"
buildButton.Parent = offlinePanel
addCorner(buildButton, 8)

local function switchTab(tabName)
	local isLive = tabName == "live"
	livePanel.Visible = isLive
	offlinePanel.Visible = not isLive
	liveTabBtn.BackgroundColor3 = isLive and COLOR_RAISED or COLOR_PANEL
	liveTabBtn.TextColor3 = isLive and COLOR_INK or COLOR_INK_MUTE
	liveTabBtn.Font = isLive and Enum.Font.GothamBold or Enum.Font.GothamMedium
	offlineTabBtn.BackgroundColor3 = (not isLive) and COLOR_RAISED or COLOR_PANEL
	offlineTabBtn.TextColor3 = (not isLive) and COLOR_INK or COLOR_INK_MUTE
	offlineTabBtn.Font = (not isLive) and Enum.Font.GothamBold or Enum.Font.GothamMedium
end

liveTabBtn.MouseButton1Click:Connect(function()
	switchTab("live")
end)

offlineTabBtn.MouseButton1Click:Connect(function()
	switchTab("offline")
end)

-- ---- Scene Builder & In-Place Upsert Engine --------------------------------

local VALID_CLASSES = {
	ScreenGui = true,
	Frame = true,
	TextLabel = true,
	TextButton = true,
	TextBox = true,
	ImageLabel = true,
	ScrollingFrame = true,
}

local FONT_MAP = {
	GothamBold = Enum.Font.GothamBold,
	GothamMedium = Enum.Font.GothamMedium,
	Gotham = Enum.Font.Gotham,
	FredokaOne = Enum.Font.FredokaOne,
	Code = Enum.Font.Code,
	SourceSansBold = Enum.Font.SourceSansBold,
}

local function hexToColor3(hex)
	if type(hex) ~= "string" then
		return Color3.fromRGB(255, 255, 255)
	end
	local clean = hex:gsub("#", "")
	if #clean ~= 6 then
		return Color3.fromRGB(255, 255, 255)
	end
	local r = tonumber(clean:sub(1, 2), 16) or 255
	local g = tonumber(clean:sub(3, 4), 16) or 255
	local b = tonumber(clean:sub(5, 6), 16) or 255
	return Color3.fromRGB(r, g, b)
end

local function makeUDim2(scaleTable, offsetTable)
	local sx = (type(scaleTable) == "table" and tonumber(scaleTable.x)) or 0
	local sy = (type(scaleTable) == "table" and tonumber(scaleTable.y)) or 0
	local ox = (type(offsetTable) == "table" and tonumber(offsetTable.x)) or 0
	local oy = (type(offsetTable) == "table" and tonumber(offsetTable.y)) or 0
	return UDim2.new(sx, math.round(ox), sy, math.round(oy))
end

local function buildColorSequence(stops)
	if type(stops) ~= "table" or #stops < 2 then
		return nil
	end
	local normalized = {}
	for _, stop in ipairs(stops) do
		if type(stop) == "table" then
			local t = tonumber(stop.at)
			if t and t == t then
				table.insert(normalized, {
					at = math.clamp(t, 0, 1),
					color = hexToColor3(stop.color),
				})
			end
		end
	end
	if #normalized < 2 then
		return nil
	end
	table.sort(normalized, function(a, b)
		return a.at < b.at
	end)
	if normalized[1].at > 0 then
		table.insert(normalized, 1, { at = 0, color = normalized[1].color })
	end
	if normalized[#normalized].at < 1 then
		table.insert(normalized, { at = 1, color = normalized[#normalized].color })
	end
	local keypoints = {}
	for _, item in ipairs(normalized) do
		table.insert(keypoints, ColorSequenceKeypoint.new(item.at, item.color))
	end
	return ColorSequence.new(keypoints)
end

local function clearManagedDecorators(inst)
	for _, child in ipairs(inst:GetChildren()) do
		if child:GetAttribute(ATTR_MANAGED) == true then
			child:Destroy()
		end
	end
end

local function applyNodeProperties(inst, rawNode)
	inst.Name = type(rawNode.name) == "string" and rawNode.name ~= "" and rawNode.name or rawNode.cls
	clearManagedDecorators(inst)

	if inst:IsA("ScreenGui") then
		inst.ResetOnSpawn = false
		inst.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
		inst.Enabled = rawNode.initialVisible ~= false

		local bgTrans = tonumber(rawNode.transparency)
		if bgTrans == nil then
			bgTrans = 1
		end
		local hasGradient = type(rawNode.gradient) == "table" and type(rawNode.gradient.stops) == "table" and #rawNode.gradient.stops >= 2
		if bgTrans < 1 or hasGradient then
			local backdrop = Instance.new("Frame")
			backdrop.Name = "ScreenBackground"
			backdrop.Size = UDim2.fromScale(1, 1)
			backdrop.Position = UDim2.fromScale(0, 0)
			backdrop.BackgroundColor3 = hexToColor3(rawNode.color)
			backdrop.BackgroundTransparency = math.clamp(bgTrans, 0, 1)
			backdrop.BorderSizePixel = 0
			backdrop.ZIndex = 0
			backdrop:SetAttribute(ATTR_MANAGED, true)
			if hasGradient then
				local seq = buildColorSequence(rawNode.gradient.stops)
				if seq then
					local grad = Instance.new("UIGradient")
					grad.Color = seq
					grad.Rotation = tonumber(rawNode.gradient.rotation) or 0
					grad:SetAttribute(ATTR_MANAGED, true)
					grad.Parent = backdrop
				end
			end
			backdrop.Parent = inst
		end
	elseif inst:IsA("GuiObject") then
		inst.Position = makeUDim2(rawNode.pos, rawNode.posOffset)
		inst.Size = makeUDim2(rawNode.size, rawNode.sizeOffset)
		if type(rawNode.anchor) == "table" then
			inst.AnchorPoint = Vector2.new(tonumber(rawNode.anchor.x) or 0, tonumber(rawNode.anchor.y) or 0)
		else
			inst.AnchorPoint = Vector2.new(0, 0)
		end
		inst.BackgroundColor3 = hexToColor3(rawNode.color)
		inst.BackgroundTransparency = tonumber(rawNode.transparency) or 0
		inst.BorderSizePixel = 0
		inst.ZIndex = math.round(tonumber(rawNode.zindex) or 1)
		inst.Rotation = tonumber(rawNode.rotation) or 0
		inst.LayoutOrder = math.round(tonumber(rawNode.layoutOrder) or 0)
		inst.Visible = rawNode.initialVisible ~= false

		if inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox") then
			inst.Text = type(rawNode.text) == "string" and rawNode.text or ""
			inst.TextColor3 = hexToColor3(rawNode.textColor or "#ffffff")
			inst.TextSize = math.round(tonumber(rawNode.textSize) or 16)
			inst.Font = FONT_MAP[rawNode.font] or Enum.Font.GothamMedium
			inst.TextScaled = rawNode.textScaled == true
			inst.TextWrapped = rawNode.textWrapped == true
		end
		if inst:IsA("ImageLabel") then
			inst.Image = type(rawNode.image) == "string" and rawNode.image or ""
			inst.ImageColor3 = hexToColor3(rawNode.imageColor or "#ffffff")
		end
	end

	if type(rawNode.cornerRadius) == "number" and rawNode.cornerRadius > 0 and not inst:IsA("ScreenGui") then
		local corner = Instance.new("UICorner")
		corner.CornerRadius = UDim.new(0, math.round(rawNode.cornerRadius))
		corner:SetAttribute(ATTR_MANAGED, true)
		corner.Parent = inst
	end

	if type(rawNode.stroke) == "table" and not inst:IsA("ScreenGui") then
		local stroke = Instance.new("UIStroke")
		stroke.Color = hexToColor3(rawNode.stroke.color or "#ffffff")
		stroke.Thickness = tonumber(rawNode.stroke.thickness) or 1
		stroke.Transparency = tonumber(rawNode.stroke.transparency) or 0
		stroke:SetAttribute(ATTR_MANAGED, true)
		stroke.Parent = inst
	end

	if type(rawNode.gradient) == "table" and not inst:IsA("ScreenGui") then
		local seq = buildColorSequence(rawNode.gradient.stops)
		if seq then
			local grad = Instance.new("UIGradient")
			grad.Color = seq
			grad.Rotation = tonumber(rawNode.gradient.rotation) or 0
			grad:SetAttribute(ATTR_MANAGED, true)
			grad.Parent = inst
		end
	end

	if rawNode.layout == "list" then
		local listLayout = Instance.new("UIListLayout")
		listLayout.SortOrder = Enum.SortOrder.LayoutOrder
		listLayout.Padding = UDim.new(0, 8)
		listLayout:SetAttribute(ATTR_MANAGED, true)
		listLayout.Parent = inst
	elseif rawNode.layout == "grid" then
		local gridLayout = Instance.new("UIGridLayout")
		gridLayout.SortOrder = Enum.SortOrder.LayoutOrder
		local computed = rawNode.gridLayout
		if type(computed) == "table" and type(computed.cellSize) == "table" and type(computed.cellPadding) == "table" then
			gridLayout.CellSize = makeUDim2(computed.cellSize.scale, computed.cellSize.offset)
			gridLayout.CellPadding = makeUDim2(computed.cellPadding.scale, computed.cellPadding.offset)
			local maxCells = tonumber(computed.maxCells)
			if maxCells and maxCells > 0 then
				gridLayout.FillDirectionMaxCells = math.floor(maxCells)
			end
		end
		gridLayout:SetAttribute(ATTR_MANAGED, true)
		gridLayout.Parent = inst
	end

	if type(rawNode.padding) == "number" and rawNode.padding > 0 then
		local pad = Instance.new("UIPadding")
		local u = UDim.new(0, math.round(rawNode.padding))
		pad.PaddingTop = u
		pad.PaddingBottom = u
		pad.PaddingLeft = u
		pad.PaddingRight = u
		pad:SetAttribute(ATTR_MANAGED, true)
		pad.Parent = inst
	end

	if type(rawNode.aspectRatio) == "number" and rawNode.aspectRatio > 0 and not inst:IsA("ScreenGui") then
		local ratio = Instance.new("UIAspectRatioConstraint")
		ratio.AspectRatio = rawNode.aspectRatio
		ratio:SetAttribute(ATTR_MANAGED, true)
		ratio.Parent = inst
	end

	if (type(rawNode.minSize) == "table" or type(rawNode.maxSize) == "table") and not inst:IsA("ScreenGui") then
		local limit = Instance.new("UISizeConstraint")
		if type(rawNode.minSize) == "table" then
			limit.MinSize = Vector2.new(tonumber(rawNode.minSize.x) or 0, tonumber(rawNode.minSize.y) or 0)
		end
		if type(rawNode.maxSize) == "table" then
			limit.MaxSize = Vector2.new(tonumber(rawNode.maxSize.x) or math.huge, tonumber(rawNode.maxSize.y) or math.huge)
		end
		limit:SetAttribute(ATTR_MANAGED, true)
		limit.Parent = inst
	end
end

local function collectExistingNodes(parentTarget, sceneId)
	local map = {}
	if type(sceneId) ~= "string" or sceneId == "" then
		return map
	end
	for _, child in ipairs(parentTarget:GetChildren()) do
		if child:GetAttribute(ATTR_SCENE_ID) == sceneId then
			local rootNodeId = child:GetAttribute(ATTR_NODE_ID)
			if type(rootNodeId) == "string" then
				map[rootNodeId] = child
			end
			for _, desc in ipairs(child:GetDescendants()) do
				local descId = desc:GetAttribute(ATTR_NODE_ID)
				if type(descId) == "string" then
					map[descId] = desc
				end
			end
		end
	end
	return map
end

local function applySceneDocument(decoded, options)
	if type(decoded) ~= "table" then
		return false, "Invalid scene payload."
	end

	local scene = decoded.scene
	if type(scene) ~= "table" and type(decoded[1]) == "table" then
		scene = decoded
	end
	if type(scene) ~= "table" or #scene == 0 then
		return false, "Expected a non-empty v1 scene array."
	end

	local parentTarget = StarterGui
	if targetMode == "Selected" then
		local selected = Selection:Get()
		if selected[1] then
			parentTarget = selected[1]
		else
			return false, "No instance selected in Explorer."
		end
	end

	local opts = type(options) == "table" and options or {}
	local sceneId = type(opts.sceneId) == "string" and opts.sceneId ~= "" and opts.sceneId or nil
	local useUpsert = opts.mode == "upsert" and sceneId ~= nil

	local recordingId = nil
	if ChangeHistoryService.TryBeginRecording then
		local beginOk, id = pcall(function()
			return ChangeHistoryService:TryBeginRecording("RobloxGuiMakerSync", "Sync Roblox GUI Maker Scene")
		end)
		if beginOk then
			recordingId = id
		end
	end

	local applyOk, resultMsg = pcall(function()
		local existingById = useUpsert and collectExistingNodes(parentTarget, sceneId) or {}
		local reusedCount = 0
		local createdCount = 0
		local activeById = {}
		local orderedNodes = {}

		for _, rawNode in ipairs(scene) do
			if type(rawNode) == "table" and VALID_CLASSES[rawNode.cls] and type(rawNode.id) == "string" then
				local existing = existingById[rawNode.id]
				local inst = nil
				if existing and existing.Parent ~= nil and existing.ClassName == rawNode.cls then
					inst = existing
					reusedCount += 1
				else
					inst = Instance.new(rawNode.cls)
					inst:SetAttribute(ATTR_NODE_ID, rawNode.id)
					if existing and existing.Parent ~= nil then
						-- Preserve user-created non-managed children when a node's class changed
						for _, child in ipairs(existing:GetChildren()) do
							if child:GetAttribute(ATTR_MANAGED) ~= true and child:GetAttribute(ATTR_NODE_ID) == nil then
								child.Parent = inst
							end
						end
					end
					createdCount += 1
				end

				applyNodeProperties(inst, rawNode)
				activeById[rawNode.id] = inst
				table.insert(orderedNodes, { raw = rawNode, inst = inst })
			end
		end

		local roots = {}
		for _, entry in ipairs(orderedNodes) do
			local parentId = entry.raw.parentId
			local resolvedParent = (type(parentId) == "string" and activeById[parentId]) or nil
			if resolvedParent then
				entry.inst.Parent = resolvedParent
			else
				if sceneId then
					entry.inst:SetAttribute(ATTR_SCENE_ID, sceneId)
				end
				entry.inst.Parent = parentTarget
				table.insert(roots, entry.inst)
			end
		end

		if useUpsert then
			for oldId, oldInst in pairs(existingById) do
				if activeById[oldId] ~= oldInst and oldInst.Parent ~= nil then
					oldInst:Destroy()
				end
			end
		end

		if #roots > 0 and opts.selectRoots ~= false then
			Selection:Set(roots)
		end

		if useUpsert and reusedCount > 0 then
			return string.format("Updated %d / created %d GUI node(s) in %s.", reusedCount, createdCount, parentTarget.Name)
		end
		return string.format("Built %d GUI instance(s) in %s.", #orderedNodes, parentTarget.Name)
	end)

	if recordingId and ChangeHistoryService.FinishRecording then
		pcall(function()
			ChangeHistoryService:FinishRecording(
				recordingId,
				applyOk and Enum.FinishRecordingOperation.Commit or Enum.FinishRecordingOperation.Cancel
			)
		end)
	elseif applyOk then
		pcall(function()
			ChangeHistoryService:SetWaypoint("RobloxGuiMakerSync")
		end)
	end

	if not applyOk then
		return false, "Sync apply failed: " .. tostring(resultMsg)
	end
	return true, resultMsg
end

local function buildSceneFromJson(rawJson)
	local ok, decoded = pcall(function()
		return HttpService:JSONDecode(rawJson)
	end)
	if not ok or type(decoded) ~= "table" then
		return false, "Invalid JSON syntax."
	end
	return applySceneDocument(decoded, { mode = "new", selectRoots = true })
end

-- ---- Live Sync Client (explicitly opt-in via Connect button) ---------------

local sessionActive = false
local sessionGeneration = 0
local sessionCode = nil
local pluginToken = nil
local lastRev = 0
local sawPaired = false

local function resetLiveUi()
	connectButton.Text = "Connect Live Sync"
	connectButton.BackgroundColor3 = COLOR_PRIMARY
	connectButton.TextColor3 = COLOR_ON_PRIMARY
	codeBox.Text = "— — — — — —"
end

local function disconnectLiveSync(silent)
	local prevCode = sessionCode
	local prevToken = pluginToken
	sessionActive = false
	sessionGeneration += 1
	sessionCode = nil
	pluginToken = nil
	lastRev = 0
	sawPaired = false
	resetLiveUi()

	if prevCode and prevToken then
		task.spawn(function()
			pcall(function()
				HttpService:RequestAsync({
					Url = SYNC_RELAY_URL .. "/v1/sessions/" .. prevCode,
					Method = "DELETE",
					Headers = {
						Authorization = "Bearer " .. prevToken,
					},
				})
			end)
		end)
	end

	if not silent then
		setStatus("Disconnected from Live Sync.", COLOR_INK_DIM)
	end
end

local function isPermissionError(errText)
	local lower = string.lower(tostring(errText or ""))
	return string.find(lower, "http requests are not enabled", 1, true) ~= nil
		or string.find(lower, "permission", 1, true) ~= nil
		or string.find(lower, "blocked", 1, true) ~= nil
end

local function startLiveSync()
	if sessionActive then
		disconnectLiveSync(false)
		return
	end

	sessionGeneration += 1
	local myGen = sessionGeneration
	setStatus("Connecting to sync.robloxguimaker.app…", COLOR_FOCUS)
	connectButton.Text = "Connecting…"

	task.spawn(function()
		local ok, res = pcall(function()
			return HttpService:RequestAsync({
				Url = SYNC_RELAY_URL .. "/v1/sessions",
				Method = "POST",
				Headers = {
					["Content-Type"] = "application/json",
				},
				Body = "{}",
			})
		end)

		if myGen ~= sessionGeneration then
			return
		end

		if not ok then
			resetLiveUi()
			if isPermissionError(res) then
				setStatus("Allow plugin HTTP access to sync.robloxguimaker.app in Manage Plugins.", COLOR_DANGER)
			else
				setStatus("Could not reach sync relay: " .. tostring(res), COLOR_DANGER)
			end
			return
		end

		if not res.Success then
			resetLiveUi()
			setStatus(string.format("Relay returned HTTP %d.", tonumber(res.StatusCode) or 0), COLOR_DANGER)
			return
		end

		local decOk, data = pcall(function()
			return HttpService:JSONDecode(res.Body)
		end)
		if not decOk or type(data) ~= "table" or type(data.code) ~= "string" or type(data.pluginToken) ~= "string" then
			resetLiveUi()
			setStatus("Invalid response from sync relay.", COLOR_DANGER)
			return
		end

		sessionActive = true
		sessionCode = data.code
		pluginToken = data.pluginToken
		lastRev = 0
		sawPaired = false

		codeBox.Text = data.code
		connectButton.Text = "Disconnect"
		connectButton.BackgroundColor3 = COLOR_RAISED
		connectButton.TextColor3 = COLOR_DANGER
		setStatus("Waiting for web /editor — enter code " .. data.code, COLOR_FOCUS)

		local consecutiveErrors = 0
		while sessionActive and myGen == sessionGeneration do
			local pollUrl = string.format(
				"%s/v1/sessions/%s/poll?since=%d&paired=%s",
				SYNC_RELAY_URL,
				sessionCode,
				lastRev,
				sawPaired and "1" or "0"
			)
			local pollOk, pollRes = pcall(function()
				return HttpService:RequestAsync({
					Url = pollUrl,
					Method = "GET",
					Headers = {
						Authorization = "Bearer " .. pluginToken,
					},
				})
			end)

			if not sessionActive or myGen ~= sessionGeneration then
				break
			end

			if not pollOk then
				if isPermissionError(pollRes) then
					disconnectLiveSync(true)
					setStatus("HTTP permission denied — allow sync.robloxguimaker.app in Manage Plugins.", COLOR_DANGER)
					break
				end
				consecutiveErrors += 1
				if consecutiveErrors >= 5 then
					disconnectLiveSync(true)
					setStatus("Lost connection to sync relay. Click Connect to retry.", COLOR_DANGER)
					break
				end
				setStatus(string.format("Network hiccup, retrying (%d/5)…", consecutiveErrors), COLOR_INK_MUTE)
				task.wait(2)
			elseif pollRes.StatusCode == 401 or pollRes.StatusCode == 404 or pollRes.StatusCode == 410 then
				disconnectLiveSync(true)
				setStatus("Sync session expired. Click Connect for a new code.", COLOR_INK_DIM)
				break
			elseif not pollRes.Success then
				consecutiveErrors += 1
				if consecutiveErrors >= 5 then
					disconnectLiveSync(true)
					setStatus(string.format("Relay error HTTP %d. Click Connect to retry.", pollRes.StatusCode), COLOR_DANGER)
					break
				end
				task.wait(2)
			else
				consecutiveErrors = 0
				local pDecOk, payload = pcall(function()
					return HttpService:JSONDecode(pollRes.Body)
				end)
				if pDecOk and type(payload) == "table" then
					if payload.status == "closed" then
						disconnectLiveSync(true)
						setStatus("Session closed by web editor.", COLOR_INK_DIM)
						break
					elseif payload.status == "paired" then
						sawPaired = true
						setStatus("Connected to /editor (" .. sessionCode .. ") — ready for Push!", COLOR_SUCCESS)
					elseif payload.status == "ok" and type(payload.document) == "table" then
						sawPaired = true
						if type(payload.rev) == "number" then
							lastRev = payload.rev
						end
						local effectiveMode = syncMode == "new" and "new" or (payload.mode == "new" and "new" or "upsert")
						local builtOk, msg = applySceneDocument(payload.document, {
							sceneId = payload.sceneId,
							mode = effectiveMode,
							selectRoots = lastRev <= 1,
						})
						if builtOk then
							setStatus(string.format("Rev #%d · %s", lastRev, msg), COLOR_SUCCESS)
						else
							setStatus(msg, COLOR_DANGER)
						end
					elseif payload.paired == true and not sawPaired then
						sawPaired = true
						setStatus("Connected to /editor (" .. sessionCode .. ") — ready for Push!", COLOR_SUCCESS)
					end
				end
			end
		end
	end)
end

connectButton.MouseButton1Click:Connect(startLiveSync)

buildButton.MouseButton1Click:Connect(function()
	local success, message = buildSceneFromJson(jsonBox.Text)
	setStatus(message, success and COLOR_SUCCESS or COLOR_DANGER)
end)

toggleButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)

plugin.Unloading:Connect(function()
	disconnectLiveSync(true)
end)
