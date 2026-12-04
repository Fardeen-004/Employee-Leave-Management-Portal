variable "location" {
  description = "Azure region for the leave portal infrastructure."
  type        = string
  default     = "centralindia"
}

variable "resource_group_name" {
  description = "Name of the existing Azure resource group where portal resources will be deployed."
  type        = string
  default     = "rg-ittechgenie-devops-002"
}

variable "admin_username" {
  description = "Linux administrator account used by SSH and GitHub Actions."
  type        = string
  default     = "azureuser"
}

variable "ssh_public_key_path" {
  description = "Path to the public key for VM SSH authentication."
  type        = string
  default     = "~/.ssh/azure_itg_key.pub"
}

variable "ssh_source_address_prefix" {
  description = "Source CIDR allowed to SSH to the VM; set this to a trusted IP/32."
  type        = string
  default     = "*"
}

variable "tags" {
  description = "Common tags applied to Azure resources."
  type        = map(string)
  default = {
    project     = "ITG-DEVOPS-002"
    environment = "dev"
    managed_by  = "terraform"
  }
}