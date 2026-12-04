
data "azurerm_resource_group" "portal" {
  name = var.resource_group_name
}

resource "azurerm_virtual_network" "portal" {
  name                = "vnet-ittechgenie-devops-002"
  address_space       = ["10.0.0.0/16"]
  location            = var.location
  resource_group_name = data.azurerm_resource_group.portal.name
  tags                = var.tags
}

resource "azurerm_subnet" "portal" {
  name                 = "snet-ittechgenie-devops-002"
  resource_group_name  = data.azurerm_resource_group.portal.name
  virtual_network_name = azurerm_virtual_network.portal.name
  address_prefixes     = ["10.0.1.0/24"]
}

resource "azurerm_network_security_group" "portal" {
  name                = "nsg-ittechgenie-devops-002"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.portal.name
  tags                = var.tags

  security_rule {
    name                       = "allow-http"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_range     = "80"
    source_address_prefix      = "*"
    destination_address_prefix = "*"
  }

  security_rule {
    name                       = "allow-ssh"
    priority                   = 110
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_range     = "22"
    source_address_prefix      = var.ssh_source_address_prefix
    destination_address_prefix = "*"
  }
}

resource "azurerm_public_ip" "portal" {
  name                = "pip-ittechgenie-devops-002"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.portal.name
  allocation_method   = "Static"
  sku                 = "Standard"
  tags                = var.tags
}

resource "azurerm_network_interface" "portal" {
  name                = "nic-ittechgenie-devops-002"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.portal.name
  tags                = var.tags

  ip_configuration {
    name                          = "internal"
    subnet_id                     = azurerm_subnet.portal.id
    private_ip_address_allocation = "Dynamic"
    public_ip_address_id          = azurerm_public_ip.portal.id
  }
}

resource "azurerm_network_interface_security_group_association" "portal" {
  network_interface_id      = azurerm_network_interface.portal.id
  network_security_group_id = azurerm_network_security_group.portal.id
}

resource "azurerm_linux_virtual_machine" "portal" {
  name                            = "vm-ittechgenie-devops-002"
  computer_name                   = "itg-leave-portal"
  resource_group_name             = data.azurerm_resource_group.portal.name
  location                        = var.location
  size                            = "Standard_B2ts_v2"
  admin_username                  = var.admin_username
  disable_password_authentication = true
  network_interface_ids           = [azurerm_network_interface.portal.id]
  custom_data                     = base64encode(file("${path.module}/setup.sh"))
  tags                            = var.tags

  admin_ssh_key {
    username   = var.admin_username
    public_key = file(pathexpand(var.ssh_public_key_path))
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Standard_LRS"
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "0001-com-ubuntu-server-jammy"
    sku       = "22_04-lts"
    version   = "latest"
  }
}